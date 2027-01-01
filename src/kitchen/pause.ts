/** Lets the page answer whatever came in meanwhile, like a scroll or a tap, before the next piece of work. Unlike a timer it does not wait any longer than that. */
export const pause = (): Promise<void> =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(0);
  });
