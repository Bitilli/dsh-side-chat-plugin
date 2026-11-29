/**
 * Browser half of the Side chat plugin.
 *
 * The side chat is a native embedded Conversation for an ephemeral forked
 * Session. This module only contributes:
 *  - the compact selection bar (continue in main / ask in side, or quote in a
 *    side Conversation);
 *  - the `sidechat` resource provider that binds a child Session to the tab;
 *  - the sidebar tab type that hosts the native Conversation.
 */
window.__ModuleLoader__.load({
  id: 'dsh-side-chat-plugin',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { createPortal } = require('react-dom')
    const { createElement: h, useCallback, useEffect, useRef, useState } = React

    const NS = 'sideChat'
    const API = '/api/side-chat'
    const KIND = 'sidechat'
    const TAB_ID = 'dsh-side-chat-plugin'
    const HUB_KIND = 'sidechat-hub'
    const HUB_ID = 'dsh-side-chat-plugin/hub'
    const ADDRESS_PREFIX = 'dsh-resource://sidechat/session/'
    const purgingParents = new Set()

    const zh = {
      'tab.title': '侧边对话',
      'guide.title': '侧边聊天',
      'guide.description': '基于当前对话新建一个侧边聊天',
      'hub.title': '侧边聊天',
      'hub.intro': '侧边聊天会继承当前对话的工作区、文件、工具、模型和权限。关闭右侧边栏会清除全部侧边聊天。',
      'hub.new': '新建侧边聊天',
      'hub.creating': '正在创建侧边聊天…',
      'hub.existing': '已打开的侧边聊天',
      'hub.failed': '创建失败：',
      'close.oneTitle': '删除这个侧边聊天？',
      'close.oneBody': '关闭会删除这个侧边聊天的全部消息、引用和临时会话日志，且无法撤销或恢复。\n\n主对话不会受影响，其他侧边聊天会保留；正在生成的回答会立即停止。',
      'close.lastTitle': '删除当前对话的全部侧边聊天？',
      'close.lastBody': '这是当前对话的最后一个侧边聊天。关闭会删除当前对话下的全部侧边聊天、消息、引用和临时会话日志，且无法撤销或恢复。\n\n主对话不会受影响；正在生成的回答会立即停止。',
      'close.confirm': '删除并关闭',
      'close.cancel': '取消',
      'bar.continue': '在主对话继续问',
      'bar.side': '在侧边问',
      'bar.sideQuote': '引用并追问',
      'bar.close': '关闭操作栏',
      'bar.busy': '正在创建侧边对话…',
      'bar.failed': '操作失败，请重试。',
      'quote.label': '引用',
      'quote.detail': '选中片段',
      'quote.source': '引用自当前对话',
      'quote.current': '当前对话',
      'anno.placeholder': '添加可选评论…',
      'anno.save': '保存批注',
      'anno.marker': '批注',
      'anno.noComment': '无评论',
      'anno.commentPrefix': '批注：',
      'anno.delete': '删除批注',
      'anno.quoteMain': '在主对话继续问',
      'anno.askSide': '在侧边问',
      'anno.quoteSide': '引用并追问',
      'anno.chip': '条注释',
      'anno.chipHint': '这些注释会随下一条消息一起发送',
    }

    const en = {
      'tab.title': 'Side chat',
      'guide.title': 'Side chats',
      'guide.description': 'Start a side chat from this conversation',
      'hub.title': 'Side chat',
      'hub.intro': 'A side chat inherits this conversation’s workspace, files, tools, model and permissions. Closing the right sidebar clears every side chat.',
      'hub.new': 'New side chat',
      'hub.creating': 'Creating side chat…',
      'hub.existing': 'Open side chats',
      'hub.failed': 'Could not create: ',
      'close.oneTitle': 'Delete this side chat?',
      'close.oneBody': 'Closing deletes this side chat’s messages, quote and temporary Session log. It cannot be undone or restored.\n\nThe main conversation is unaffected and other side chats stay open; a running answer stops immediately.',
      'close.lastTitle': 'Delete every side chat in this conversation?',
      'close.lastBody': 'This is the last side chat in this conversation. Closing deletes every side chat, message, quote and temporary Session log under this conversation. It cannot be undone or restored.\n\nThe main conversation is unaffected; a running answer stops immediately.',
      'close.confirm': 'Delete and close',
      'close.cancel': 'Cancel',
      'bar.continue': 'Continue in main',
      'bar.side': 'Ask in side',
      'bar.sideQuote': 'Quote and ask',
      'bar.close': 'Dismiss actions',
      'bar.busy': 'Creating side chat…',
      'bar.failed': 'Action failed. Try again.',
      'quote.label': 'Quote',
      'quote.detail': 'Selected excerpt',
      'quote.source': 'Quoted from this conversation',
      'quote.current': 'This conversation',
      'anno.placeholder': 'Add an optional comment…',
      'anno.save': 'Save annotation',
      'anno.marker': 'Annotation',
      'anno.noComment': 'No comment',
      'anno.commentPrefix': 'Comment: ',
      'anno.delete': 'Delete annotation',
      'anno.quoteMain': 'Continue in main',
      'anno.askSide': 'Ask in side',
      'anno.quoteSide': 'Quote and ask',
      'anno.chip': 'annotations',
      'anno.chipHint': 'These comments are sent with the next message',
    }

    const css = `
      .dsc-bar{position:fixed;z-index:80;display:flex;flex-direction:column;gap:6px;align-items:stretch;
        min-width:240px;max-width:min(360px,calc(100vw - 16px));padding:5px;border-radius:12px;
        background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);
        box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font:inherit}
      .dsc-barRow{display:flex;gap:4px;align-items:center}
      .dsc-barButton{appearance:none;border:0;cursor:pointer;background:transparent;color:inherit;
        font:inherit;font-size:13px;line-height:1.3;padding:6px 9px;border-radius:8px;white-space:nowrap}
      .dsc-barButton:hover{background:var(--dsw-alias-bg-layer-2)}
      .dsc-barButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
      .dsc-barButton[data-primary]{color:var(--dsw-alias-brand-primary);font-weight:600}
      .dsc-barClose{width:28px;justify-content:center;padding:6px 0;color:var(--dsw-alias-label-secondary)}
      .dsc-barError{font-size:12px;color:var(--dsw-alias-state-error-primary);padding:0 8px 2px}
      .dsc-barHint{font-size:11px;color:var(--dsw-alias-label-secondary);padding:0 8px 2px}
      .dsc-annoComposer{display:flex;gap:5px;align-items:center;padding:1px 2px 2px}
      .dsc-annoInput{flex:1;min-width:0;height:28px;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);
        border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
        font:inherit;font-size:12px;line-height:1.3;padding:0 8px;outline:none}
      .dsc-annoInput::placeholder{color:var(--dsw-alias-label-secondary)}
      .dsc-annoInput:focus{border-color:var(--dsw-alias-brand-primary)}
      .dsc-annoSave{appearance:none;flex:none;width:28px;height:28px;border:0;border-radius:50%;cursor:pointer;
        background:var(--dsw-alias-brand-primary);color:#fff;font:600 14px/1 inherit;display:flex;align-items:center;
        justify-content:center;padding:0}
      .dsc-annoSave:hover{filter:brightness(.95)}
      .dsc-annoSave:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .dsc-annoLayer{position:fixed;inset:0;z-index:70;pointer-events:none}
      .dsc-annoMarker{position:fixed;z-index:71;width:20px;height:20px;padding:0;border:2px solid var(--dsw-alias-bg-overlay);
        border-radius:50%;background:var(--dsw-alias-brand-primary);color:#fff;cursor:pointer;
        display:flex;align-items:center;justify-content:center;font:600 11px/1 inherit;
        box-shadow:0 1px 4px rgba(0,0,0,.25);transform:translate(-50%,-50%);pointer-events:auto}
      .dsc-annoMarker:hover{filter:brightness(1.08)}
      .dsc-annoMarker:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .dsc-annoPopover{position:fixed;z-index:72;width:min(300px,calc(100vw - 24px));box-sizing:border-box;
        padding:12px;border-radius:12px;background:var(--dsw-alias-bg-overlay);
        border:1px solid var(--dsw-alias-border-l2);box-shadow:var(--dsw-elevation-panel);
        color:var(--dsw-alias-label-primary);font:inherit}
      .dsc-annoExcerpt{margin:0 0 7px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary);
        overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
      .dsc-annoComment{margin:0 0 10px;font-size:13px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
      .dsc-annoComment[data-empty]{color:var(--dsw-alias-label-secondary);font-style:italic}
      .dsc-annoActions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
      .dsc-annoAction{appearance:none;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;cursor:pointer;
        background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1.3;
        padding:5px 8px}
      .dsc-annoAction:hover{background:var(--dsw-alias-bg-layer-2)}
      .dsc-annoAction:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
      .dsc-annoDelete{margin-left:auto;color:var(--dsw-alias-state-error-primary);border-color:transparent;
        background:transparent}
      .dsc-annoDelete:hover{background:var(--dsw-alias-bg-layer-2)}
      .dsc-annoChip{position:absolute;left:12px;top:-34px;display:inline-flex;align-items:center;gap:6px;
        padding:5px 9px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;
        background:var(--dsw-alias-bg-overlay);box-shadow:var(--dsw-elevation-panel);
        color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1.2;pointer-events:auto}
      .dsc-annoChipIcon{display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary)}
      body[data-dsh-side-bar="1"] [data-text-interaction-surface]{display:none !important}

      .dsc-native{display:flex;flex-direction:column;height:100%;min-height:0}

      .dsc-hub{display:flex;flex-direction:column;gap:12px;height:100%;min-height:0;overflow:auto;
        padding:22px 20px;color:var(--dsw-alias-label-primary);font:inherit}
      .dsc-hubTitle{margin:0;font-size:16px;line-height:1.4;font-weight:600}
      .dsc-hubText{margin:0;font-size:13px;line-height:1.65;color:var(--dsw-alias-label-secondary)}
      .dsc-hubButton{appearance:none;border:1px solid var(--dsw-alias-brand-primary);cursor:pointer;
        align-self:flex-start;border-radius:10px;padding:8px 14px;font:inherit;font-size:13px;
        color:#fff;background:var(--dsw-alias-brand-primary)}
      .dsc-hubButton:hover{filter:brightness(.96)}
      .dsc-hubButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .dsc-hubButton:disabled{cursor:default;opacity:.6}
      .dsc-hubError{margin:0;font-size:12px;line-height:1.5;color:var(--dsw-alias-state-error-primary)}
      .dsc-hubSection{margin-top:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
      .dsc-hubList{display:flex;flex-direction:column;gap:6px}
      .dsc-hubItem{appearance:none;text-align:left;cursor:pointer;border:1px solid var(--dsw-alias-border-l1);
        border-radius:10px;background:var(--dsw-alias-bg-layer-1);padding:9px 11px;font:inherit;
        font-size:13px;line-height:1.45;color:var(--dsw-alias-label-primary)}
      .dsc-hubItem:hover{background:var(--dsw-alias-bg-layer-2)}
      .dsc-hubItem:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}

      .dsc-confirmBackdrop{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;
        justify-content:center;padding:24px;background:rgba(0,0,0,.34)}
      .dsc-confirmDialog{width:min(430px,100%);box-sizing:border-box;padding:20px;border-radius:14px;
        background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l2);
        box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font:inherit}
      .dsc-confirmTitle{margin:0 0 8px;font-size:16px;line-height:1.4;font-weight:600}
      .dsc-confirmBody{margin:0;font-size:13px;line-height:1.65;color:var(--dsw-alias-label-secondary);
        white-space:pre-line}
      .dsc-confirmActions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
      .dsc-confirmButton{appearance:none;cursor:pointer;border-radius:9px;padding:7px 13px;
        font:inherit;font-size:13px;line-height:1.35}
      .dsc-confirmButton:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
      .dsc-confirmCancel{border:1px solid var(--dsw-alias-border-l2);background:transparent;
        color:var(--dsw-alias-label-primary)}
      .dsc-confirmCancel:hover{background:var(--dsw-alias-bg-layer-2)}
      .dsc-confirmDanger{border:1px solid var(--dsw-alias-state-error-primary);background:var(--dsw-alias-state-error-primary);
        color:#fff}
      .dsc-confirmDanger:hover{filter:brightness(.95)}
    `

    function parseAddress(value) {
      let url
      try {
        url = new URL(value)
      } catch {
        return undefined
      }
      if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'sidechat') return undefined
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length !== 2 || parts[0] !== 'session') return undefined
      const parentSessionId = url.searchParams.get('parent')
      if (parentSessionId === null || parentSessionId === '') return undefined
      try {
        const childSessionId = decodeURIComponent(parts[1])
        if (childSessionId === '') return undefined
        return {
          childSessionId,
          parentSessionId,
          title: url.searchParams.get('title') ?? '',
        }
      } catch {
        return undefined
      }
    }

    function addressOf(childSessionId, parentSessionId, title) {
      const query = new URLSearchParams({ parent: parentSessionId, title: title ?? '' })
      return `${ADDRESS_PREFIX}${encodeURIComponent(childSessionId)}?${query.toString()}`
    }

    async function apiJson(path, { method = 'GET', body } = {}) {
      const response = await fetch(`${API}${path}`, {
        method,
        credentials: 'same-origin',
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      let payload = {}
      try {
        payload = await response.json()
      } catch {
        payload = {}
      }
      if (!response.ok) {
        const error = new Error(payload.message ?? `HTTP ${response.status}`)
        error.code = payload.code
        error.status = response.status
        throw error
      }
      return payload
    }

    function elementOf(node) {
      return node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement ?? null
    }

    let activeConfirmation = null
    const confirmationQueue = []
    let confirmationSerial = 0

    /** Ask before a destructive side-chat close; the tab has already been asked to close. */
    function requestConfirmation(request) {
      confirmationQueue.push(request)
      if (activeConfirmation === null) showNextConfirmation()
    }

    function showNextConfirmation() {
      const request = confirmationQueue.shift()
      if (request === undefined) return
      const serial = ++confirmationSerial
      const backdrop = document.createElement('div')
      backdrop.className = 'dsc-confirmBackdrop'
      const dialog = document.createElement('div')
      dialog.className = 'dsc-confirmDialog'
      dialog.setAttribute('role', 'alertdialog')
      dialog.setAttribute('aria-modal', 'true')
      dialog.setAttribute('aria-labelledby', `dsc-confirm-title-${serial}`)
      dialog.setAttribute('aria-describedby', `dsc-confirm-body-${serial}`)

      const title = document.createElement('h2')
      title.className = 'dsc-confirmTitle'
      title.id = `dsc-confirm-title-${serial}`
      title.textContent = request.title
      const body = document.createElement('p')
      body.className = 'dsc-confirmBody'
      body.id = `dsc-confirm-body-${serial}`
      body.textContent = request.body
      const actions = document.createElement('div')
      actions.className = 'dsc-confirmActions'
      const cancel = document.createElement('button')
      cancel.type = 'button'
      cancel.className = 'dsc-confirmButton dsc-confirmCancel'
      cancel.textContent = request.cancelLabel
      const confirm = document.createElement('button')
      confirm.type = 'button'
      confirm.className = 'dsc-confirmButton dsc-confirmDanger'
      confirm.textContent = request.confirmLabel
      actions.append(cancel, confirm)
      dialog.append(title, body, actions)
      backdrop.append(dialog)

      let settled = false
      const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          settle(false)
          return
        }
        if (event.key !== 'Tab') return
        const first = cancel
        const last = confirm
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
      const cleanup = () => {
        document.removeEventListener('keydown', onKeyDown, true)
        backdrop.remove()
        activeConfirmation = null
      }
      const settle = (confirmed) => {
        if (settled) return
        settled = true
        cleanup()
        if (previous?.isConnected) previous.focus({ preventScroll: true })
        try {
          const result = confirmed ? request.onConfirm?.() : request.onCancel?.()
          if (result !== undefined && typeof result.catch === 'function') {
            result.catch(error => console.error('[side-chat] close follow-up failed', error))
          }
        } catch (error) {
          console.error('[side-chat] close follow-up failed', error)
        }
        if (confirmationQueue.length > 0) setTimeout(showNextConfirmation, 0)
      }

      backdrop.addEventListener('click', event => {
        if (event.target === backdrop) settle(false)
      })
      cancel.addEventListener('click', () => settle(false))
      confirm.addEventListener('click', () => settle(true))
      document.addEventListener('keydown', onKeyDown, true)
      document.body.appendChild(backdrop)
      activeConfirmation = { dispose: cleanup }
      cancel.focus({ preventScroll: true })
    }

    function clearConfirmations() {
      confirmationQueue.length = 0
      activeConfirmation?.dispose()
      activeConfirmation = null
    }

    function insideBar(node) {
      return node instanceof Element && node.closest('[data-dsh-side-bar]') !== null
    }

    function readSelection() {
      const selection = document.getSelection()
      if (selection === null || selection.rangeCount !== 1 || selection.isCollapsed) return null
      const range = selection.getRangeAt(0)
      const start = elementOf(range.startContainer)
      const end = elementOf(range.endContainer)
      if (start === null || end === null) return null
      const source = start.closest('[data-text-interaction-source]')
      if (source === null || source === undefined || source !== end.closest('[data-text-interaction-source]')) return null
      if (!document.body.contains(source) || source.closest('[hidden],[inert],[data-text-interaction-exclude]') !== null) return null
      if (start.closest('input,textarea,select,[contenteditable="true"],button') !== null) return null
      const raw = selection.toString()
      if ([...raw.replace(/\s+/gu, '')].length < 2) return null
      const rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return null
      const full = source.innerText ?? source.textContent ?? ''
      let prefix
      let suffix
      let startOffset
      let endOffset
      let index = full.indexOf(raw)
      if (index >= 0) {
        startOffset = index
        endOffset = index + raw.length
        prefix = full.slice(Math.max(0, index - 48), index)
        suffix = full.slice(endOffset, endOffset + 48)
      } else {
        const normalizedFull = full.replace(/\s+/gu, ' ')
        const normalizedRaw = raw.replace(/\s+/gu, ' ').trim()
        index = normalizedFull.indexOf(normalizedRaw)
        if (index >= 0) {
          startOffset = index
          endOffset = index + normalizedRaw.length
          prefix = normalizedFull.slice(Math.max(0, index - 48), index)
          suffix = normalizedFull.slice(endOffset, endOffset + 48)
        }
      }
      const node = source.closest('[data-chat-node-key]')
      return {
        text: raw,
        prefix,
        suffix,
        startOffset,
        endOffset,
        blockId: node?.getAttribute('data-chat-node-key') ?? undefined,
        sideRoot: source.closest('[data-side-chat-session]'),
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        range: range.cloneRange(),
      }
    }

    function barPlacement(rect) {
      const margin = 8
      const estimatedHeight = 104
      const center = rect.left + (rect.right - rect.left) / 2
      const halfWidth = 160
      const left = Math.min(Math.max(center, halfWidth + margin), Math.max(halfWidth + margin, window.innerWidth - halfWidth - margin))
      const flip = rect.bottom + margin + estimatedHeight > window.innerHeight - margin
        && rect.top - margin - estimatedHeight > margin
      return {
        left,
        top: flip ? rect.top - margin : rect.bottom + margin,
        transform: flip ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
      }
    }

    const ANNOTATION_KEY_PREFIX = 'dsh.side-chat.annotations.v1.'
    const ANNOTATION_LIMIT = 50
    const ANNOTATION_COMMENT_LIMIT = 4_000
    const sideAnnotations = new Map()

    function annotationId() {
      return globalThis.crypto?.randomUUID?.() ?? `anno-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    }

    function annotationKey(sessionId) {
      return `${ANNOTATION_KEY_PREFIX}${sessionId}`
    }

    function validAnnotation(value) {
      return value !== null && typeof value === 'object'
        && typeof value.id === 'string' && typeof value.text === 'string'
        && typeof value.comment === 'string'
    }

    function loadAnnotations(sessionId) {
      try {
        const parsed = JSON.parse(localStorage.getItem(annotationKey(sessionId)) ?? '[]')
        if (!Array.isArray(parsed)) return []
        return parsed.filter(validAnnotation).slice(-ANNOTATION_LIMIT)
      } catch {
        return []
      }
    }

    function storeAnnotations(sessionId, annotations) {
      try {
        if (annotations.length === 0) localStorage.removeItem(annotationKey(sessionId))
        else localStorage.setItem(annotationKey(sessionId), JSON.stringify(annotations.slice(-ANNOTATION_LIMIT)))
      } catch {
        // Storage quota or privacy mode: keep the in-memory annotations.
      }
    }

    function clearSideAnnotations(sessionId) {
      sideAnnotations.delete(sessionId)
    }

    /** All rendered transcript sources in one Conversation scope. */
    function annotationSources(scopeRoot) {
      return [...document.querySelectorAll('[data-text-interaction-source]')].filter(element =>
        scopeRoot === null ? element.closest('[data-side-chat-session]') === null : scopeRoot.contains(element))
    }

    /** Rebuild a DOM Range for a stored annotation, or undefined when its source is not rendered. */
    function rangeForAnnotation(annotation, scopeRoot) {
      if (typeof annotation.text !== 'string' || annotation.text === '') return undefined
      let sources = annotationSources(scopeRoot)
      if (typeof annotation.blockId === 'string' && annotation.blockId !== '') {
        const anchored = sources.filter(element =>
          element.closest('[data-chat-node-key]')?.getAttribute('data-chat-node-key') === annotation.blockId)
        if (anchored.length > 0) sources = anchored
      }
      for (const source of sources) {
        const range = rangeForText(source, annotation.text, annotation.prefix, annotation.suffix)
        if (range !== undefined) return range
      }
      return undefined
    }

    function rangeForText(source, exact, prefix, suffix) {
      const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT)
      const nodes = []
      let full = ''
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement?.closest('script,style,[aria-hidden="true"]') !== null) continue
        if (node.data.length === 0) continue
        nodes.push({ node, start: full.length, end: full.length + node.data.length })
        full += node.data
      }
      if (nodes.length === 0) return undefined
      let index = full.indexOf(exact)
      if (index < 0) return undefined
      let chosen = index
      while (index >= 0) {
        const before = full.slice(Math.max(0, index - 48), index)
        const after = full.slice(index + exact.length, index + exact.length + 48)
        if ((prefix === undefined || before.endsWith(prefix))
          && (suffix === undefined || after.startsWith(suffix))) {
          chosen = index
          break
        }
        index = full.indexOf(exact, index + 1)
        if (index >= 0) chosen = index
      }
      const locate = (offset) => {
        for (const entry of nodes) {
          if (offset >= entry.start && offset <= entry.end) {
            return { node: entry.node, offset: Math.min(offset - entry.start, entry.node.data.length) }
          }
        }
        const last = nodes[nodes.length - 1]
        return { node: last.node, offset: last.node.data.length }
      }
      const start = locate(chosen)
      const end = locate(chosen + exact.length)
      const range = document.createRange()
      range.setStart(start.node, start.offset)
      range.setEnd(end.node, end.offset)
      return range
    }

    /** Screen position for a numbered annotation marker, or undefined when off screen. */
    function markerPoint(range) {
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 || rect.height > 0)
      const rect = rects[rects.length - 1] ?? range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return undefined
      if (rect.bottom < 0 || rect.top > window.innerHeight) return undefined
      return {
        left: Math.min(Math.max(rect.right, 10), window.innerWidth - 10),
        top: rect.top + rect.height / 2,
      }
    }

    const annotationCache = new Map()
    const annotationSides = new Map()
    const annotationListeners = new Map()

    function annotationsFor(sessionId) {
      return annotationCache.get(sessionId) ?? []
    }

    function notifyAnnotations(sessionId) {
      for (const listener of annotationListeners.get(sessionId) ?? []) listener()
    }

    function subscribeAnnotations(sessionId, listener) {
      let listeners = annotationListeners.get(sessionId)
      if (listeners === undefined) {
        listeners = new Set()
        annotationListeners.set(sessionId, listeners)
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) annotationListeners.delete(sessionId)
      }
    }

    function postAnnotations(sessionId, annotations) {
      const unsent = annotations
        .filter(annotation => !annotation.sent && annotation.comment.trim() !== '')
        .map(annotation => ({
          id: annotation.id,
          text: annotation.text,
          comment: annotation.comment,
        }))
      void apiJson('/annotations', {
        method: 'POST',
        body: { sessionId, annotations: unsent },
      }).catch(error => console.error('[side-chat] annotation sync failed', error))
    }

    function ensureAnnotations(sessionId, isSide) {
      if (annotationCache.has(sessionId)) return
      const list = isSide ? (sideAnnotations.get(sessionId) ?? []) : loadAnnotations(sessionId)
      annotationCache.set(sessionId, list)
      annotationSides.set(sessionId, isSide)
      if (list.some(annotation => !annotation.sent && annotation.comment.trim() !== '')) {
        postAnnotations(sessionId, list)
      }
      notifyAnnotations(sessionId)
    }

    function setAnnotations(sessionId, list, isSide, { sync = true } = {}) {
      const next = list.slice(-ANNOTATION_LIMIT)
      annotationCache.set(sessionId, next)
      annotationSides.set(sessionId, isSide)
      if (isSide) sideAnnotations.set(sessionId, next)
      else storeAnnotations(sessionId, next)
      if (sync) postAnnotations(sessionId, next)
      notifyAnnotations(sessionId)
    }

    function clearSessionAnnotations(sessionId) {
      const had = annotationCache.has(sessionId)
      annotationCache.delete(sessionId)
      annotationSides.delete(sessionId)
      sideAnnotations.delete(sessionId)
      if (had) {
        postAnnotations(sessionId, [])
        notifyAnnotations(sessionId)
      }
    }

    function markAnnotationsSent(sessionId) {
      const current = annotationsFor(sessionId)
      const next = current.map(annotation => annotation.sent ? annotation : { ...annotation, sent: true })
      if (next.every((annotation, index) => annotation.sent === current[index]?.sent)) return
      setAnnotations(sessionId, next, annotationSides.get(sessionId) === true, { sync: false })
    }

    function useAnnotations(sessionId) {
      const [, force] = useState(0)
      useEffect(() => subscribeAnnotations(sessionId, () => force(value => value + 1)), [sessionId])
      return annotationsFor(sessionId)
    }

    /** Composer-card chip showing how many comments will ride the next message. */
    function AnnotationChip({ sessionId, useInput, t }) {
      const annotations = useAnnotations(sessionId)
      const input = useInput(state => state)
      const previousPhase = useRef(input?.phase)
      useEffect(() => {
        const phase = input?.phase
        if (phase === 'sending' && previousPhase.current !== 'sending') markAnnotationsSent(sessionId)
        previousPhase.current = phase
      }, [input?.phase, sessionId])
      const count = annotations.filter(annotation => !annotation.sent && annotation.comment.trim() !== '').length
      if (count === 0) return null
      return h('div', {
        className: 'dsc-annoChip',
        title: t('anno.chipHint'),
        'data-dsh-side-annotations': '',
      },
        h('span', { className: 'dsc-annoChipIcon', 'aria-hidden': 'true' }, h(SideChatGlyph, { size: 14 })),
        h('span', null, `${count} ${t('anno.chip')}`),
      )
    }

    /** Selection bar for the main or an embedded side Conversation. */
    function SelectionBridge({ hostCtx, sessionId, inputActions, t }) {
      const [bar, setBar] = useState(null)
      const [busy, setBusy] = useState(false)
      const [failure, setFailure] = useState('')
      const [comment, setComment] = useState('')
      const [markers, setMarkers] = useState([])
      const [activeMarkerId, setActiveMarkerId] = useState(null)
      const annotations = useAnnotations(sessionId)
      const barRef = useRef(null)
      const markerRef = useRef(null)
      const firstButtonRef = useRef(null)
      const keyboardRef = useRef(false)
      const frameRef = useRef(0)
      const infoRef = useRef(null)
      const sideRef = useRef(false)
      const sideScopeRef = useRef(null)
      const markerFrameRef = useRef(0)
      const markerSignatureRef = useRef('')

      const close = useCallback(() => {
        infoRef.current = null
        setBar(null)
        setBusy(false)
        setFailure('')
        setComment('')
      }, [])

      const update = useCallback(() => {
        if (busy) return
        if (barRef.current !== null && barRef.current.contains(document.activeElement)) return
        const info = readSelection()
        if (info === null) {
          if (infoRef.current !== null) close()
          return
        }
        // Every mounted Conversation has its own bridge. Only the bridge whose
        // composer lives in the selected source's scope may show a bar; otherwise
        // a main selection would also pop a "quote in side" bar from an open side
        // Conversation, producing two boxes.
        const ownRoot = markerRef.current?.closest('[data-side-chat-session]') ?? null
        if (info.sideRoot !== ownRoot) {
          if (infoRef.current !== null) close()
          return
        }
        infoRef.current = info
        sideRef.current = ownRoot !== null
        const placement = barPlacement(info.rect)
        setBar({ ...info, ...placement, inSide: ownRoot !== null })
        if (keyboardRef.current) {
          requestAnimationFrame(() => firstButtonRef.current?.focus({ preventScroll: true }))
        }
        keyboardRef.current = false
      }, [busy, close])

      const schedule = useCallback(() => {
        if (frameRef.current !== 0) return
        frameRef.current = requestAnimationFrame(() => {
          frameRef.current = 0
          update()
        })
      }, [update])

      const clearSelection = () => {
        document.getSelection()?.removeAllRanges()
      }

      const addAnnotation = (info, note, sent = false) => {
        const side = sideScopeRef.current !== null
        const annotation = {
          id: annotationId(),
          text: info.text,
          prefix: info.prefix,
          suffix: info.suffix,
          blockId: info.blockId,
          comment: String(note ?? '').trim().slice(0, ANNOTATION_COMMENT_LIMIT),
          sent: sent === true,
          createdAt: Date.now(),
        }
        setAnnotations(sessionId, [...annotationsFor(sessionId), annotation], side, { sync: !sent })
        return annotation
      }

      const removeAnnotation = (id) => {
        setAnnotations(
          sessionId,
          annotationsFor(sessionId).filter(annotation => annotation.id !== id),
          sideScopeRef.current !== null,
        )
        setActiveMarkerId(null)
      }

      const saveAnnotation = () => {
        const info = infoRef.current
        if (info === null || busy) return
        addAnnotation(info, comment, false)
        clearSelection()
        close()
      }

      const insertQuote = () => {
        const info = infoRef.current
        if (info === null || busy) return
        const summary = {
          label: t('quote.label'),
          title: sideRef.current ? t('tab.title') : t('quote.current'),
          detail: t('quote.detail'),
          body: info.text,
        }
        if (!(inputActions?.insertQuote(info.text, summary) ?? false)) {
          setFailure(t('bar.failed'))
          return
        }
        if (comment.trim() !== '') addAnnotation(info, comment, false)
        clearSelection()
        close()
      }

      const actMain = () => {
        const info = infoRef.current
        if (info === null || busy) return
        const sent = `${info.text}\n\n${t('quote.source')}`
        const summary = {
          label: t('quote.label'),
          title: t('quote.current'),
          detail: t('quote.detail'),
          body: sent,
        }
        if (!(inputActions?.insertQuote(sent, summary) ?? false)) {
          setFailure(t('bar.failed'))
          return
        }
        if (comment.trim() !== '') addAnnotation(info, comment, false)
        clearSelection()
        close()
      }

      const actSide = async () => {
        const info = infoRef.current
        if (info === null || busy) return
        setBusy(true)
        setFailure('')
        const note = comment.trim()
        try {
          const payload = {
            parentSessionId: sessionId,
            anchorMessageId: undefined,
            comment: note,
            quote: {
              exact: info.text,
              prefix: info.prefix,
              suffix: info.suffix,
              startOffset: info.startOffset,
              endOffset: info.endOffset,
              blockId: info.blockId,
            },
          }
          const result = await apiJson('/create', { method: 'POST', body: payload })
          if (typeof result.sessionId !== 'string') throw new Error('missing side-chat session id')
          if (note !== '') addAnnotation(info, note, true)
          const address = result.address ?? addressOf(result.sessionId, sessionId, result.title)
          hostCtx.sidebarRight.openResource(address)
          clearSelection()
          close()
        } catch (error) {
          setFailure(error?.message ?? t('bar.failed'))
          setBusy(false)
        }
      }

      useEffect(() => {
        const onPointerDown = (event) => {
          if (event.target instanceof Element && insideBar(event.target)) return
          keyboardRef.current = false
        }
        const onPointerUp = (event) => {
          if (event.target instanceof Element && insideBar(event.target)) return
          schedule()
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape' && infoRef.current !== null) {
            close()
            return
          }
          if (event.key === 'Shift') keyboardRef.current = true
          if (infoRef.current === null || event.altKey === false) return
          if (event.key.toLowerCase() === 'q') {
            event.preventDefault()
            if (sideRef.current) insertQuote()
            else actMain()
          } else if (event.key.toLowerCase() === 's' && !sideRef.current) {
            event.preventDefault()
            void actSide()
          }
        }
        const onKeyUp = (event) => {
          if (event.key === 'Shift') schedule()
        }
        const onScroll = () => {
          if (infoRef.current === null) return
          const rect = infoRef.current.range.getBoundingClientRect()
          if (rect.width === 0 && rect.height === 0) {
            close()
            return
          }
          infoRef.current.rect = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
          setBar(current => current === null ? current : { ...current, ...barPlacement(rect) })
        }
        const onResize = () => {
          if (infoRef.current === null) return
          const rect = infoRef.current.range.getBoundingClientRect()
          infoRef.current.rect = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
          setBar(current => current === null ? current : { ...current, ...barPlacement(rect) })
        }
        document.addEventListener('selectionchange', schedule)
        document.addEventListener('pointerup', onPointerUp)
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('keyup', onKeyUp)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onResize)
        return () => {
          document.removeEventListener('selectionchange', schedule)
          document.removeEventListener('pointerup', onPointerUp)
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
          document.removeEventListener('keyup', onKeyUp)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', onResize)
          if (frameRef.current !== 0) cancelAnimationFrame(frameRef.current)
          requestAnimationFrame(() => {
            if (document.querySelector('.dsc-bar') === null) document.body.removeAttribute('data-dsh-side-bar')
          })
        }
      }, [close, schedule, busy])

      // The native quote surface is hidden while any of our bars is mounted.
      // Checking the DOM instead of a per-bridge flag keeps another Conversation's
      // bar from being uncovered when this one closes.
      useEffect(() => {
        if (bar !== null) {
          document.body.setAttribute('data-dsh-side-bar', '1')
          return
        }
        const frame = requestAnimationFrame(() => {
          if (document.querySelector('.dsc-bar') === null) document.body.removeAttribute('data-dsh-side-bar')
        })
        return () => cancelAnimationFrame(frame)
      }, [bar])

      useEffect(() => {
        const side = markerRef.current?.closest('[data-side-chat-session]') ?? null
        sideScopeRef.current = side
        ensureAnnotations(sessionId, side !== null)
        setActiveMarkerId(null)
      }, [sessionId])

      const refreshMarkers = useCallback(() => {
        if (markerFrameRef.current !== 0) return
        markerFrameRef.current = requestAnimationFrame(() => {
          markerFrameRef.current = 0
          const scope = sideScopeRef.current
          const next = []
          annotations.forEach((annotation, index) => {
            const range = rangeForAnnotation(annotation, scope)
            if (range === undefined) return
            const point = markerPoint(range)
            if (point === undefined) return
            next.push({
              id: annotation.id,
              number: index + 1,
              left: point.left,
              top: point.top,
              annotation,
            })
          })
          const signature = JSON.stringify(next.map(item =>
            [item.id, item.number, Math.round(item.left), Math.round(item.top)]))
          if (signature === markerSignatureRef.current) return
          markerSignatureRef.current = signature
          setMarkers(next)
          setActiveMarkerId(current =>
            current !== null && next.some(item => item.id === current) ? current : null)
        })
      }, [annotations])

      useEffect(() => { refreshMarkers() }, [refreshMarkers])

      useEffect(() => {
        if (annotations.length === 0) return
        let timer = 0
        const scheduleMarkers = () => {
          if (timer !== 0) return
          timer = setTimeout(() => {
            timer = 0
            refreshMarkers()
          }, 150)
        }
        const isOwnUi = (node) => {
          const element = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement
          return element instanceof Element
            && element.closest('[data-dsh-side-annotations],.dsc-bar,.dsc-annoChip,.dsc-confirmBackdrop') !== null
        }
        const observer = new MutationObserver(records => {
          for (const record of records) {
            if (record.type === 'characterData') {
              if (!isOwnUi(record.target)) {
                scheduleMarkers()
                return
              }
              continue
            }
            const nodes = [...record.addedNodes, ...record.removedNodes]
            if (nodes.length === 0) continue
            if (!nodes.every(isOwnUi)) {
              scheduleMarkers()
              return
            }
          }
        })
        observer.observe(document.body, { childList: true, subtree: true, characterData: true })
        window.addEventListener('scroll', scheduleMarkers, true)
        window.addEventListener('resize', scheduleMarkers)
        return () => {
          observer.disconnect()
          window.removeEventListener('scroll', scheduleMarkers, true)
          window.removeEventListener('resize', scheduleMarkers)
          if (timer !== 0) clearTimeout(timer)
        }
      }, [annotations.length, refreshMarkers])

      useEffect(() => {
        if (activeMarkerId === null) return
        const onPointerDown = (event) => {
          if (event.target instanceof Element && event.target.closest('[data-dsh-side-annotations]') !== null) return
          setActiveMarkerId(null)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setActiveMarkerId(null)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [activeMarkerId])

      const marker = h('span', {
        ref: markerRef,
        hidden: true,
        'data-dsh-side-bridge': '',
        'aria-hidden': 'true',
      })

      const activeMarker = markers.find(item => item.id === activeMarkerId)
      const markerLayer = markers.length === 0 ? null : createPortal(
        h('div', { className: 'dsc-annoLayer', 'data-dsh-side-annotations': '' },
          markers.map(item => h('button', {
            key: item.id,
            type: 'button',
            className: 'dsc-annoMarker',
            style: { left: `${item.left}px`, top: `${item.top}px` },
            'aria-label': `${t('anno.marker')} ${item.number}`,
            title: item.annotation.comment || t('anno.noComment'),
            onClick: () => setActiveMarkerId(current => current === item.id ? null : item.id),
          }, String(item.number)))),
        document.body,
      )

      const popover = activeMarker === undefined ? null : (() => {
        const above = activeMarker.top > window.innerHeight - 220
        const left = Math.min(Math.max(activeMarker.left, 150), Math.max(150, window.innerWidth - 150))
        return createPortal(
          h('div', {
            className: 'dsc-annoPopover',
            'data-dsh-side-annotations': '',
            style: {
              left: `${left}px`,
              top: `${above ? activeMarker.top - 14 : activeMarker.top + 14}px`,
              transform: above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
            },
            onPointerDown: event => event.stopPropagation(),
          },
            h('p', { className: 'dsc-annoExcerpt' },
              `“${activeMarker.annotation.text.slice(0, 140)}${activeMarker.annotation.text.length > 140 ? '…' : ''}”`),
            h('p', {
              className: 'dsc-annoComment',
              ...(activeMarker.annotation.comment.trim() === '' ? { 'data-empty': '' } : {}),
            }, activeMarker.annotation.comment.trim() === ''
              ? t('anno.noComment')
              : activeMarker.annotation.comment),
            h('div', { className: 'dsc-annoActions' },
              h('button', {
                type: 'button',
                className: 'dsc-annoAction dsc-annoDelete',
                onClick: () => removeAnnotation(activeMarker.id),
              }, t('anno.delete')),
            ),
          ),
          document.body,
        )
      })()

      if (bar === null) return h(React.Fragment, null, marker, markerLayer, popover)
      return h(React.Fragment, null,
        marker,
        markerLayer,
        popover,
        createPortal(
          h('div', {
            ref: barRef,
            className: 'dsc-bar',
            role: 'toolbar',
            'aria-label': bar.inSide ? t('bar.sideQuote') : t('bar.continue'),
            'data-dsh-side-bar': '',
            style: { left: `${bar.left}px`, top: `${bar.top}px`, transform: bar.transform },
            onPointerDown: (event) => {
              if (event.target instanceof Element && event.target.closest('input,textarea') !== null) return
              event.preventDefault()
            },
          },
            h('div', { className: 'dsc-annoComposer' },
              h('input', {
                type: 'text',
                className: 'dsc-annoInput',
                value: comment,
                placeholder: t('anno.placeholder'),
                'aria-label': t('anno.placeholder'),
                disabled: busy,
                onPointerDown: event => event.stopPropagation(),
                onChange: event => setComment(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    event.stopPropagation()
                    saveAnnotation()
                  } else if (event.key === 'Escape') {
                    event.preventDefault()
                    event.stopPropagation()
                    close()
                  }
                },
              }),
              h('button', {
                type: 'button',
                className: 'dsc-annoSave',
                'aria-label': t('anno.save'),
                title: t('anno.save'),
                disabled: busy,
                onPointerDown: event => event.preventDefault(),
                onClick: saveAnnotation,
              }, '✓'),
            ),
            h('div', { className: 'dsc-barRow' },
              h('button', {
                ref: firstButtonRef,
                type: 'button',
                className: 'dsc-barButton',
                'data-primary': '',
                'aria-keyshortcuts': 'Alt+Q',
                onPointerDown: event => event.preventDefault(),
                onClick: bar.inSide ? insertQuote : actMain,
              }, bar.inSide ? `❝ ${t('bar.sideQuote')}` : `↩ ${t('bar.continue')}`),
              bar.inSide ? null : h('button', {
                type: 'button',
                className: 'dsc-barButton',
                'aria-keyshortcuts': 'Alt+S',
                onPointerDown: event => event.preventDefault(),
                onClick: () => { void actSide() },
              }, `◧ ${t('bar.side')}`),
              h('button', {
                type: 'button',
                className: 'dsc-barButton dsc-barClose',
                'aria-label': t('bar.close'),
                title: t('bar.close'),
                onPointerDown: event => event.preventDefault(),
                onClick: close,
              }, '×'),
            ),
            busy ? h('div', { className: 'dsc-barHint' }, t('bar.busy')) : null,
            failure === '' ? null : h('div', { className: 'dsc-barError', role: 'alert' }, failure),
            h('div', { className: 'dsc-barHint' }, bar.inSide ? 'Alt+Q · Esc' : 'Alt+Q / Alt+S · Esc'),
          ),
          document.body,
        ),
      )
    }

    /** Start-page glyph for the side-chat door. */
    function SideChatGlyph({ size = 22, className }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        className, 'aria-hidden': 'true',
      },
        h('path', {
          d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.6 3.6A1 1 0 0 1 4 18.8V5.5Z',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M8 8.5h8M8 11.5h5',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
        }))
    }

    /** Start-page launcher: creates or reopens a side chat in this conversation. */
    function SideChatHub({ sessionId, useTabInfo, t }) {
      const { tab } = useTabInfo()
      const [entries, setEntries] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const started = useRef(false)

      const open = (address) => {
        if (typeof address !== 'string' || address === '') return
        tab.actions.openResource(address, { replaceTab: true })
      }

      const createAndOpen = useCallback(async () => {
        setBusy(true)
        setError('')
        try {
          const result = await apiJson('/create', {
            method: 'POST',
            body: { parentSessionId: sessionId },
          })
          if (typeof result.sessionId !== 'string') throw new Error('missing side-chat session id')
          open(result.address ?? addressOf(result.sessionId, sessionId, result.title))
        } catch (failure) {
          setError(`${t('hub.failed')}${failure?.message ?? ''}`)
          setBusy(false)
        }
      }, [sessionId, tab, t])

      useEffect(() => {
        if (started.current) return
        started.current = true
        let cancelled = false
        void (async () => {
          setBusy(true)
          try {
            const payload = await apiJson(`/list?parentSessionId=${encodeURIComponent(sessionId)}`)
            if (cancelled) return
            const rows = Array.isArray(payload.sessions) ? payload.sessions : []
            setEntries(rows)
            if (rows.length === 0) {
              await createAndOpen()
            } else {
              setBusy(false)
            }
          } catch (failure) {
            if (cancelled) return
            setEntries([])
            setError(`${t('hub.failed')}${failure?.message ?? ''}`)
            setBusy(false)
          }
        })()
        return () => { cancelled = true }
      }, [sessionId, createAndOpen, t])

      return h('div', { className: 'dsc-hub' },
        h('h2', { className: 'dsc-hubTitle' }, t('hub.title')),
        h('p', { className: 'dsc-hubText' }, t('hub.intro')),
        h('button', {
          type: 'button',
          className: 'dsc-hubButton',
          disabled: busy,
          onClick: () => { void createAndOpen() },
        }, busy ? t('hub.creating') : t('hub.new')),
        error === '' ? null : h('p', { className: 'dsc-hubError', role: 'alert' }, error),
        entries !== null && entries.length > 0
          ? h('div', { className: 'dsc-hubSection' }, t('hub.existing'))
          : null,
        entries !== null && entries.length > 0
          ? h('div', { className: 'dsc-hubList' }, entries.map(entry =>
            h('button', {
              key: entry.sessionId,
              type: 'button',
              className: 'dsc-hubItem',
              onClick: () => open(entry.address),
            }, entry.title || entry.sessionId)))
          : null,
      )
    }

    /** Native Conversation body for one side-chat Session resource. */
    function SideChatTab({ hostCtx, sessionId, useTabInfo, useResource, SessionProvider, renderSlot, renderFactorySlot, t }) {
      const { tab, sidebar } = useTabInfo()
      const parsed = parseAddress(tab.contentId)
      const resource = useResource(tab.contentId)
      const purged = useRef(false)
      const wasExpanded = useRef(sidebar.expanded)
      const parentId = parsed?.parentSessionId ?? sessionId

      useEffect(() => {
        if (wasExpanded.current && !sidebar.expanded && !purged.current) {
          purged.current = true
          void purgeParent(hostCtx, parentId)
        }
        wasExpanded.current = sidebar.expanded
      }, [hostCtx, parentId, sidebar.expanded])

      useEffect(() => {
        if (resource.status !== 'failed' || tab.actions?.close === undefined) return
        // A tab restored after the Host purged its ephemeral Session has no
        // resource; close the dead tab instead of showing an empty pane.
        const timer = setTimeout(() => { tab.actions.close() }, 100)
        return () => clearTimeout(timer)
      }, [resource.status, tab])

      if (resource.value === undefined) {
        return h('div', { className: 'dsc-native', 'data-side-chat-session': parsed?.childSessionId ?? '' })
      }
      return h('div', {
        className: 'dsc-native',
        'data-side-chat-session': parsed?.childSessionId ?? resource.value.childSessionId,
      },
        h(SessionProvider, { session: resource.value.reference },
          h(NativeConversation, { renderFactorySlot, renderSlot })),
      )
    }

    /** Render the shared Conversation under the child SessionProvider. */
    function NativeConversation({ renderFactorySlot, renderSlot }) {
      if (renderFactorySlot !== undefined) {
        return renderFactorySlot('conversation.content', { variant: 'embedded', phase: 'active', hero: false }, {
          slots: { views: FixedChatConversationView },
        })
      }
      return renderSlot('sidebar.chat.conversation', {})
    }

    /** Fixed Chat selection used by the embedded Conversation occurrence. */
    function FixedChatConversationView(props) {
      return h(React.Fragment, null, props.renderSlot('conversation.session', { view: 'chat' }))
    }

    async function purgeParent(hostCtx, parentSessionId) {
      if (purgingParents.has(parentSessionId)) return
      clearConfirmations()
      purgingParents.add(parentSessionId)
      try {
        const result = await apiJson('/purge', { method: 'POST', body: { parentSessionId } })
        for (const sessionId of result.deleted ?? []) clearSessionAnnotations(sessionId)
        const tabs = hostCtx.sidebarRight.openTabs.getSnapshot()
          .filter(tab => tab.kind === KIND && tab.sessionId === parentSessionId)
        for (const tab of tabs) {
          try {
            hostCtx.sidebarRight.close(tab.tabId)
          } catch {
            // The tab may already be closing.
          }
        }
      } catch (error) {
        console.error('[side-chat] purge failed', error)
      } finally {
        setTimeout(() => purgingParents.delete(parentSessionId), 500)
      }
    }

    function waitForAbort(signal) {
      if (signal.aborted) return Promise.resolve()
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve(), { once: true })
      })
    }

    function sideChatResource(sessions) {
      return {
        protocol: 'sidechat',
        async *open(resourceAddress, { signal }) {
          const parsed = parseAddress(resourceAddress)
          if (parsed === undefined) throw new Error(`side-chat: invalid address "${resourceAddress}"`)
          if (signal.aborted) return
          const reference = sessions.retain(parsed.childSessionId, { source: 'sidebarChat', signal })
          try {
            yield {
              ok: true,
              value: {
                childSessionId: parsed.childSessionId,
                parentSessionId: parsed.parentSessionId,
                title: parsed.title,
                reference,
              },
            }
            await waitForAbort(signal)
          } finally {
            reference.release()
          }
        },
      }
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'side-chat: zh copy')
      ctx.effect(() => ctx.locale.register(NS, 'en', en), 'side-chat: en copy')
      ctx.effect(() => {
        const tag = document.createElement('style')
        tag.dataset.plugin = 'dsh-side-chat-plugin'
        tag.dataset.pluginCss = 'dsh-side-chat-plugin/style.css'
        tag.textContent = css
        document.head.appendChild(tag)
        return () => tag.remove()
      }, 'side-chat: styles')

      // Keep the main-composer selection bar for both the main chat and an
      // embedded side Conversation; the side variant only quotes into the side
      // composer and never nests another side chat.
      ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
        name: 'conversation.composer.dock',
        id: 'side-chat-selection',
        locale: NS,
      }, props => h(SelectionBridge, { ...props, hostCtx: ctx })))

      ctx.slots.inject('conversation.input.overlay', () => ctx.slots.register({
        name: 'conversation.input.overlay',
        id: 'side-chat-annotations',
        locale: NS,
      }, AnnotationChip))

      ctx.effect(() => ctx.resources.register(sideChatResource(ctx.sessions)), 'side-chat: resource provider')

      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: KIND,
        patterns: [`${ADDRESS_PREFIX}**`],
        priority: 'extension',
        keepMounted: true,
        canOpen: address => parseAddress(address) !== undefined,
        title: address => {
          const parsed = parseAddress(address)
          return parsed !== undefined && parsed.title !== '' ? parsed.title : t('tab.title')
        },
      }), 'side-chat: sidebar tab type')

      ctx.effect(() => ctx.sidebarRight.registerCloseHandler(KIND, (parentSessionId, tab) => {
        if (purgingParents.has(parentSessionId)) return
        const parsed = parseAddress(tab.contentId)
        if (parsed === undefined) return
        const siblings = ctx.sidebarRight.openTabs.getSnapshot()
          .filter(candidate => candidate.kind === KIND && candidate.sessionId === parentSessionId)
        const closingLast = siblings.length <= 1
        const remove = () => {
          if (closingLast) {
            void purgeParent(ctx, parentSessionId)
            return
          }
          void apiJson('/delete', {
            method: 'POST',
            body: { sessionId: parsed.childSessionId, parentSessionId },
          }).then(() => clearSessionAnnotations(parsed.childSessionId))
            .catch(error => console.error('[side-chat] delete failed', error))
        }
        const reopen = () => {
          try {
            ctx.sidebarRight.openResource(tab.contentId)
          } catch (error) {
            console.error('[side-chat] could not reopen after cancel', error)
          }
        }
        requestConfirmation({
          title: t(closingLast ? 'close.lastTitle' : 'close.oneTitle'),
          body: t(closingLast ? 'close.lastBody' : 'close.oneBody'),
          confirmLabel: t('close.confirm'),
          cancelLabel: t('close.cancel'),
          onConfirm: remove,
          onCancel: reopen,
        })
      }), 'side-chat: close handler')

      ctx.effect(() => () => clearConfirmations(), 'side-chat: confirmations')

      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: TAB_ID,
        locale: NS,
        children: { 'sidebar.chat.conversation': { kind: 'single', scope: 'session' } },
      }, props => h(SideChatTab, { ...props, hostCtx: ctx })))

      // Start-page entry: picking the card opens this page type, which creates
      // (or reopens) a side chat and is replaced by its native resource tab.
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: HUB_ID,
        kind: HUB_KIND,
        priority: 'extension',
        title: () => t('guide.title'),
        guide: [{
          id: 'new',
          order: 20,
          title: () => t('guide.title'),
          description: () => t('guide.description'),
          icon: SideChatGlyph,
        }],
      }), 'side-chat: guide type')

      ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
        name: 'sidebar.right.pane.tab',
        key: HUB_ID,
        locale: NS,
      }, SideChatHub))
    }

    exports.name = 'side-chat'
    exports.inject = ['slots', 'locale', 'sessions', 'sidebarRight', 'sidebarRightTabs', 'resources']
    exports.apply = apply
    return module.exports
  },
})
