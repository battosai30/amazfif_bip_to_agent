export function BasePage(opts) {
  return Object.assign({}, opts, {
    request(data, o) { return globalThis.__responder(data, o); },
    call() {},
  });
}
