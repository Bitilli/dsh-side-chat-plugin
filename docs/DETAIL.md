# Side chat

Side chats are **ephemeral native forks**. They exist to ask a follow-up about a
selected passage without leaving the main conversation, while still seeing the
parent’s workspace, tools, files and permissions.

## What happens when you choose “Ask in side”

1. The Client maps the selection to a rendered source, an exact string, a
   prefix/suffix window, offsets and the rendered block key.
2. The Host resolves the selected message to its **surface event seq**, reads the
   parent log through `sessionQuery.readSession`, and builds a fork seed with
   `buildForkSeed(events, boundary)`. This copies the parent prefix through the
   anchor, not the whole conversation and not another project’s chats.
3. The Host creates a real Session/Agent with that seed and the parent’s `cwd`,
   `agentPreset` and live model selection. During Agent setup,
   `agentPresets.composeFrom(childCtx, parentAgent.ctx)` composes the parent’s
   tools, prompt sections and Skills onto the child.
4. The Host appends one user-role boundary message containing the parent label,
   anchor message id, exact excerpt and surrounding context. The model sees it;
   the side transcript shows it.
5. The parent’s permission preset is applied to the child. The native composer
   therefore starts with the same model API / `max` / `high` / permission preset
   as the main conversation and can be changed there.
6. A right-Sidebar tab opens a `dsh-resource://sidechat/session/<child>` resource.
   The tab body wraps the shared embedded Conversation in a `SessionProvider`, so
   the UI is the product’s own chat UI, not a copy.

## Selection bar

- Main transcript: **在主对话继续问** inserts a removable quote block into the
  current composer; **在侧边问** creates the native side chat.
- Side transcript: only **引用并追问** is shown. It quotes the selection into the
  side chat’s own composer; it never nests another side chat.
- The bar appears only for one non-collapsed selection inside a rendered message
  source. Selections shorter than two effective characters, across two messages,
  or inside the composer/buttons/menus are ignored.
- `Alt+Q` activates the primary action, `Alt+S` asks in side from the main chat,
  `Esc` dismisses. The bar is positioned above/below the selection and keeps the
  selection alive on pointer-down.
- While the bar is open, the shipped quote pill is hidden by a scoped `body`
  attribute; the primary action uses the same `inputActions.insertQuote` path.

## Starting from the Start page

The right sidebar’s guide (the **开始** page) gets a **侧边聊天** card from the
plugin’s page-type definition. The card opens a small launcher page:

- If the conversation has no open side chats, the launcher immediately creates a
  blank side chat forked at the conversation’s current tail and replaces itself
  with that chat’s native tab. No selection is required.
- If side chats are already open, it lists them and offers **新建侧边聊天**.
- A blank side chat has no quote boundary message; the fork is anchored at the
  latest parent message. The first question in the side composer is the start of
  the side turn. Selection-based side chats still inject the exact quote.
- The launcher does not create any extra durable state; it uses the same registry
  and the same close/purge rules.

## Inline annotations

The selection bar carries an optional single-line comment box and a save button,
in addition to the quote actions.

- **Saving an annotation** records the selected excerpt, prefix/suffix, rendered
  node key and the comment. It creates a numbered marker at the end of the
  selected text. The comment is **not** inserted into the composer, and the
  composer draft is left untouched.
- A **N 条注释** chip floats above the composer card while comments are pending.
  The chip is information-only; the normal send button remains the only send
  action. Typing the overall message and sending is unchanged.
- Clicking a numbered marker opens a small popover with the excerpt, the comment
  and **删除批注**. Deleting removes the marker and removes any still-pending
  comment from the next request.
- **Request-only delivery**: the browser posts pending comments to
  `POST /api/side-chat/annotations`. The Host installs one dynamic
  `system-prompt/assemble` context per live Agent. When a user message arms the
  pending comments, that context text is part of the next model request. It is
  never appended as a `user/message`, so the transcript and the composer do not
  gain a synthetic annotation message. Comments are consumed at the end of the
  turn; comments added while a turn is running stay pending for the next message.
- **Persistence**: main-conversation annotations live in `localStorage`
  (`dsh.side-chat.annotations.v1.<session>`); side-chat annotations live in
  client memory and disappear with the ephemeral side chat. Unsent main
  annotations are re-posted after a reload. Pending Host state is memory-only and
  is also cleared on plugin unload.
- **Scope**: the same conversation-scope rule as the selection bar applies:
  markers and the chip belong to the Conversation that owns the selected text.
  A side chat’s annotations are not shown in the main conversation and are
  cleared when the side chat is purged.

## Inheritance and tools

| Capability | How the side chat gets it |
| --- | --- |
| Parent history to the anchor | `buildForkSeed` inclusive prefix + synthetic fork closers |
| Workspace / files | `meta.cwd` from the parent Session header |
| Agent preset / tools / Skills | `agentPresets.composeFrom(childCtx, parent.ctx)` during setup |
| Model API / `max` / `high` | parent `agent.model.current()`, recorded on the child with `model.select()` |
| Permission preset | parent `permissionPresets.current()`, applied with `set()` |
| Selection source | injected boundary message with anchor id and exact/prefix/suffix |

The side chat is an ordinary Session (not a `subagent`), so the Session Controller
can prompt it normally. It is created without a workspace attachment, so it does
not add a row to the workspace conversation list.

## Ephemeral cleanup

The plugin keeps only identities in `DSH_HOME/side-chat/<profile>/ephemeral.json`;
conversation text lives in the Session log and nowhere else.

Closing a side-chat **tab** asks first. The confirmation names what is deleted —
the side chat’s messages, quote and temporary Session log — states that it cannot
be undone or restored, and notes that the main conversation is unaffected and any
running answer stops.

- **One of several side-chat tabs**: confirming removes only that side chat; the
  others stay open. Cancelling reopens the same tab from the still-live fork.
- **The last side-chat tab**: confirming removes every side chat for that parent
  (the last-tab path purges the parent scope). Cancelling reopens it.
- **Closing the side panel** (collapsing the right sidebar) purges every side chat
  for that parent directly: dispose the Agent handle, delete the Session log,
  remove its now-empty session directory, clear the registry row, and close the
  side tabs. A hard Host kill leaves registry rows that `purgeStale()` removes on
  the next startup.
- **Host/plugin unload** disposes every live handle and deletes its log.
- A restored tab whose Session was purged has no resource and closes itself.

The confirmation cannot veto the sidebar’s own close gesture; the tab closes
first and a cancel reopens the same resource address. The fork and its log are
untouched until the user confirms.

DSH has no public `session.delete` or search-index purge. This is therefore a
**best-effort** purge: session logs and registry entries are removed, but the
Session search index may retain derived text until its own rebuild.

## Permissions and Auto review

The side chat runs under the selected permission preset, including **自动审查**
when that preset is configured and its reviewer credential is available. Auto
review is a deployment feature: in this environment the reviewer route
(`deepseek-official`) reported `MISSING_CREDENTIAL`, so tool calls under Auto
failed until the preset was switched to **工作区内修改**. The side chat does not
invent a second permission system; it reports the product’s own failure.

## Known limits

- **Fork, not a summary.** The child inherits the full parent prefix through the
  anchor. It does not include later parent messages and does not sync afterward.
- **No native session deletion.** Cleanup is plugin-side and best-effort; the
  search index may retain derived text.
- **Boundary quote is a user message.** The excerpt is visible in the side
  transcript and the model sees it. It is not hidden metadata.
- **Side chats are not in the workspace list.** They are real Sessions with no
  workspace attachment; they are reachable only through the side tab while open.
- **Parent history prefix can be large.** The child inherits the parent prefix;
  token pressure follows the normal Session/compaction behavior.
- **Auto review credentials.** If the deployment’s reviewer credential is
  missing, use another permission preset; the option itself remains selectable.

## HTTP surface

All routes are exact paths on the Host connection’s authenticated `/api` channel.

| Route | Purpose |
| --- | --- |
| `POST /api/side-chat/create` | Resolve the anchor, fork the Session, inject the quote, return the resource address |
| `GET /api/side-chat/list?parentSessionId=` | Registry rows for one parent |
| `POST /api/side-chat/delete` | Purge one side chat |
| `POST /api/side-chat/purge` | Purge every side chat for one parent |

Message turns are **not** sent to these routes: the native Conversation prompts
the forked Session through the existing Session Controller and streaming path.
