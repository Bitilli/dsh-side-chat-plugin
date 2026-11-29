/**
 * Host half of the Side chat plugin.
 *
 * A side chat is an ephemeral fork of the parent Session with a live Agent, so
 * the native Conversation in the sidebar gets the same files, tools, skills,
 * model API, reasoning effort and permission presets as the main chat.
 */
import os from 'node:os'
import path from 'node:path'
import { rm, stat, rmdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { NativeSideChatManager } from './lib/manager.js'
import { EphemeralRegistry } from './lib/registry.js'
import { createSideChatFetchRoutes } from './lib/http.js'

export const name = 'side-chat'

export const inject = ['sessions', 'agents', 'connection', 'sessionPersistence', 'sessionQuery']

function storageDirectory() {
  const home = process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh')
  const profile = process.env.DSH_PROFILE
  return path.join(home, 'side-chat', typeof profile === 'string' && profile !== '' ? profile : 'default')
}

/**
 * Resolve a package shipped with this DSH installation from the CLI anchor.
 * A profile-linked bundle does not inherit the installation's node_modules, so
 * bare imports of shipped packages are resolved through DSH_INSTALL_DIR.
 */
function installRequire() {
  const installDir = process.env.DSH_INSTALL_DIR
    ?? path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh')
  return createRequire(path.join(installDir, 'package.json'))
}

function loadForkSeed() {
  const requireFromInstall = installRequire()
  const resolved = requireFromInstall.resolve('@deepseek-ai/dsh-session/fork')
  return import(pathToFileURL(resolved).href).then(module => module.buildForkSeed)
}

/**
 * Plugin entry.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
export function apply(ctx) {
  const registry = new EphemeralRegistry({ dir: storageDirectory() })
  const forkSeed = loadForkSeed().catch((error) => {
    console.error('[side-chat] cannot load the session fork builder', error)
    return undefined
  })
  const permissionPresets = ctx.get('permissionPresets')
  const agentPresets = ctx.get('agentPresets')
  const defaultModel = ctx.get('agentDefaultModel')

  const manager = new NativeSideChatManager({
    registry,
    createAgent: options => ctx.agents.create(options),
    getSession: id => ctx.sessions.get(id),
    getAgent: id => ctx.agents.get(id),
    statSession: id => ctx.sessionPersistence.stat(id),
    readSessionLog: id => ctx.sessionQuery.readSession(id),
    removePath: async (target) => {
      let info
      try {
        info = await stat(target)
      } catch {
        return
      }
      await rm(target, { recursive: true, force: true })
      if (info.isFile()) {
        // The JSONL backend stores one session in its own directory. Remove the
        // now-empty session directory so a closed side chat leaves no shell.
        try {
          await rmdir(path.dirname(target))
        } catch {
          // A shared or non-empty directory is left untouched.
        }
      }
    },
    buildSeed: async (events, boundary) => {
      const buildForkSeed = await forkSeed
      if (buildForkSeed === undefined) throw new Error('the session fork builder is unavailable')
      return buildForkSeed(events, boundary)
    },
    defaultSelection: () => defaultModel?.currentSelection(),
    permissionCurrent: session => permissionPresets?.current(session),
    permissionSet: (session, preset) => permissionPresets?.set(session, preset),
    agentPreset: session => agentPresets?.presetForSession(session),
    logger: (message, error) => console.error(`[side-chat] ${message}`, error),
  })

  const ready = manager.ready()
    .then(() => manager.purgeStale())
    .catch(error => {
      console.error('[side-chat] startup cleanup failed', error)
    })

  // Text annotations are UI-owned. The browser posts only the comments that are
  // still waiting for the next user message; the Host exposes them through a
  // per-Agent system-prompt context, so they never enter the composer draft, the
  // durable transcript, or a synthetic message.
  const pendingAnnotations = new Map()
  const armedAnnotations = new Set()
  const usedAnnotations = new Map()
  const annotationProviders = new Map()

  function annotationContext(annotations) {
    const rows = []
    for (const annotation of annotations) {
      if (rows.length >= 50) break
      const text = String(annotation?.text ?? '').trim()
      const comment = String(annotation?.comment ?? '').trim()
      if (text === '' || comment === '') continue
      rows.push(`${rows.length + 1}. 原文：“${text.length > 220 ? `${text.slice(0, 220)}…` : text}”\n   批注：${comment.length > 1_000 ? `${comment.slice(0, 1_000)}…` : comment}`)
    }
    if (rows.length === 0) return ''
    return [
      '以下是我在对话正文上添加的批注。请把这些批注作为我对所引用内容的补充说明：',
      '',
      ...rows,
    ].join('\n')
  }

  /**
   * Register the per-Agent system-prompt context that exposes pending comments to
   * the model. It is a prompt context, not a durable message: comments never
   * appear in the transcript or the composer draft.
   */
  function installAnnotationContext(agent) {
    if (annotationProviders.has(agent.id)) return
    const systemPrompt = agent.ctx?.systemPrompt
    if (systemPrompt === undefined) return
    try {
      const dispose = systemPrompt.context({
        name: 'side-chat:annotations',
        order: 1_000,
        text: () => {
          if (!armedAnnotations.has(agent.id)) return ''
          const annotations = pendingAnnotations.get(agent.id)
          if (annotations === undefined || annotations.length === 0) return ''
          const text = annotationContext(annotations)
          if (text !== '') {
            const used = usedAnnotations.get(agent.id) ?? new Set()
            for (const annotation of annotations) used.add(annotation.id)
            usedAnnotations.set(agent.id, used)
          }
          return text
        },
      })
      annotationProviders.set(agent.id, dispose)
    } catch (error) {
      console.error('[side-chat] could not install annotation context', error)
    }
  }

  function parseAnnotations(body) {
    if (body === null || typeof body !== 'object') return undefined
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    if (sessionId === '') return undefined
    const list = []
    if (Array.isArray(body.annotations)) {
      for (const value of body.annotations.slice(0, 50)) {
        if (value === null || typeof value !== 'object') continue
        const text = typeof value.text === 'string' ? value.text.slice(0, 20_000) : ''
        const comment = typeof value.comment === 'string' ? value.comment.trim().slice(0, 4_000) : ''
        if (text === '' || comment === '') continue
        list.push({ id: typeof value.id === 'string' ? value.id : '', text, comment })
      }
    }
    return { sessionId, annotations: list }
  }

  const annotationRoute = {
    path: '/api/side-chat/annotations',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        const body = parseAnnotations(await request.json())
        if (body === undefined) {
          return new Response(JSON.stringify({ code: 'invalid-annotations', message: '批注数据不合法。' }), {
            status: 400,
            headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
          })
        }
        if (body.annotations.length === 0) {
          pendingAnnotations.delete(body.sessionId)
          armedAnnotations.delete(body.sessionId)
        } else {
          pendingAnnotations.set(body.sessionId, body.annotations)
          const agent = ctx.agents.get(body.sessionId)
          if (agent !== undefined && agent.status !== 'running') armedAnnotations.add(body.sessionId)
        }
        return new Response(JSON.stringify({ ok: true, count: body.annotations.length }), {
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        })
      } catch (error) {
        return new Response(JSON.stringify({ code: 'invalid-annotations', message: error?.message ?? String(error) }), {
          status: 400,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        })
      }
    },
  }

  const routes = [...createSideChatFetchRoutes({ manager }), annotationRoute]
  ctx.effect(() => {
    const disposers = []
    for (const route of routes) {
      try {
        disposers.push(ctx.connection.fetch.register(route))
      } catch (error) {
        console.error(`[side-chat] route ${route.path} was not registered`, error)
      }
    }
    return () => {
      for (const dispose of disposers) void dispose()
    }
  }, 'side-chat: fetch routes')

  ctx.effect(() => {
    const offEvent = ctx.on('session/event', (session, event) => {
      if (event?.type !== 'user/message') return
      if ((pendingAnnotations.get(session.id)?.length ?? 0) > 0) armedAnnotations.add(session.id)
    })
    const offDisposed = ctx.on('session/disposed', (session) => {
      pendingAnnotations.delete(session.id)
      armedAnnotations.delete(session.id)
      usedAnnotations.delete(session.id)
    })
    const offCreated = ctx.on('agent/created', ({ agent }) => {
      installAnnotationContext(agent)
    })
    const offAgentDisposed = ctx.on('agent/disposed', ({ agent }) => {
      try {
        annotationProviders.get(agent.id)?.()
      } catch {
        // The agent scope may already be unwinding.
      }
      annotationProviders.delete(agent.id)
      pendingAnnotations.delete(agent.id)
      armedAnnotations.delete(agent.id)
      usedAnnotations.delete(agent.id)
    })
    const offStatus = ctx.on('agent/status', ({ agent, status }) => {
      if (status !== 'idle') return
      const used = usedAnnotations.get(agent.id)
      if (used === undefined) return
      usedAnnotations.delete(agent.id)
      armedAnnotations.delete(agent.id)
      const remaining = (pendingAnnotations.get(agent.id) ?? [])
        .filter(annotation => !used.has(annotation.id))
      if (remaining.length === 0) pendingAnnotations.delete(agent.id)
      else pendingAnnotations.set(agent.id, remaining)
    })
    for (const agent of ctx.agents.list()) installAnnotationContext(agent)
    return () => {
      offEvent()
      offDisposed()
      offCreated()
      offAgentDisposed()
      offStatus()
      for (const dispose of annotationProviders.values()) dispose()
      annotationProviders.clear()
      pendingAnnotations.clear()
      armedAnnotations.clear()
      usedAnnotations.clear()
    }
  }, 'side-chat: annotation context injection')

  ctx.effect(() => () => {
    // Best-effort exit cleanup. A hard kill leaves registry rows for the next
    // startup purge; conversation text lives only in the deleted Session logs.
    void ready.then(() => manager.disposeAll())
  }, 'side-chat: purge on unload')
}
