// Canonical IPC channel contract shared by main modules (and preload if unsandboxed).
const IPC_SEND = Object.freeze({
  READY: 'buddy:ready',
  SET_INTERACTIVE: 'buddy:set-interactive',
  PICK: 'buddy:pick',
  POMO_ACTION: 'buddy:pomo-action',
  SHELF_ACTION: 'buddy:shelf-action',
  PRESET_ACTION: 'buddy:preset-action',
  OPEN_EXTERNAL: 'buddy:open-external',
  SPOTIFY_ACTION: 'buddy:spotify-action',
  AGENT_ACTION: 'buddy:agent-action',
  AI_ASK: 'buddy:ai-ask',
  AI_CONFIRM: 'buddy:ai-confirm',
  AI_CLOSE: 'buddy:ai-close',
  START_DRAG: 'buddy:start-drag',
  LINK_ACTION: 'buddy:link-action',
});

const IPC_ON = Object.freeze({
  STATE: 'buddy:state',
  EVENT: 'buddy:event',
  METRICS: 'buddy:metrics',
  CURSOR: 'buddy:cursor',
  SHELF: 'buddy:shelf',
  DRAG: 'buddy:drag',
  AI: 'buddy:ai',
  WELCOME: 'buddy:welcome',
  COMPRESS_REQUEST: 'buddy:compress-request',
});

module.exports = { IPC_SEND, IPC_ON };
