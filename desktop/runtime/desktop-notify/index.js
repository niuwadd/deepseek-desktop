// Emits a stdout marker when a turn ends, which the desktop shell watches to
// show an OS notification (mainly useful while the window is hidden to tray).
export const name = 'desktop-notify'

export function apply(ctx) {
  ctx.on('session/event', (_session, event) => {
    if (event.type === 'turn/end') {
      process.stdout.write(`__DSH_NOTIFY__ ${JSON.stringify({ type: 'turn-end' })}\n`)
    }
  })
}
