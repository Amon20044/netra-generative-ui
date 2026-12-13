/** A host owns the available operations. Never use untrusted input to choose a URL or a credential. */
export type UiBinding = (input: unknown, signal: AbortSignal) => unknown | Promise<unknown>;
export type UiBindings = Readonly<Record<string, UiBinding>>;
export function defineUiBinding<Input, Output>(
  parse: (value: unknown) => Input,
  run: (value: Input, signal: AbortSignal) => Output | Promise<Output>,
): UiBinding {
  return (input, signal) => run(parse(input), signal);
}

// Only a reply port crosses the origin boundary. Never broadcast the result.
export const FRAME_CLIENT = `<script>
window.netra=Object.freeze({call:function(name,input){
  return new Promise(function(resolve,reject){
    var channel=new MessageChannel(), port=channel.port1;
    var timer=setTimeout(function(){port.close();reject(new Error("Binding timeout"))},10500);
    port.onmessage=function(e){
      clearTimeout(timer);port.close();
      if(e.data.ok)resolve(JSON.parse(e.data.json));else reject(new Error(e.data.error));
    };
    try{parent.postMessage({type:"nxk-call",name:name,json:JSON.stringify(input===undefined?null:input)},"*",[channel.port2])}
    catch(e){clearTimeout(timer);port.close();reject(new Error("Invalid input"))}
  });
}});
</script>`;

export function connectUiFrames(root: HTMLElement, bindings?: UiBindings): () => void {
  const win = root.ownerDocument.defaultView;
  if (!win) return () => {};
  const pending = new Set<AbortController>();
  root.setAttribute("data-nxk-owner", "");
  const listen = (event: MessageEvent) => {
    const { data, source, origin, ports } = event;
    const port = ports[0];
    if (origin !== "null" || !source || !port || data?.type !== "nxk-call") return;
    const frame = Array.from(root.querySelectorAll<HTMLIFrameElement>("iframe.nxk-frame[srcdoc][sandbox]")).find(
      (f) =>
        f.contentWindow === source && f.closest("[data-nxk-owner]") === root && !f.sandbox.contains("allow-same-origin"),
    );
    if (!frame) return;
    const fail = (error: string) => {
      port.postMessage({ ok: false, error });
      port.close();
    };
    if (
      typeof data.name !== "string" ||
      !/^[a-zA-Z][\w.-]{0,63}$/.test(data.name) ||
      !bindings ||
      !Object.prototype.hasOwnProperty.call(bindings, data.name)
    )
      return fail("Unknown binding");
    const run = bindings[data.name];
    if (typeof run !== "function" || typeof data.json !== "string" || data.json.length > 8192)
      return fail("Invalid request");
    if (pending.size >= 4) return fail("Too many requests");
    const ctrl = new AbortController();
    pending.add(ctrl);
    const timer = win.setTimeout(() => ctrl.abort(), 10000);
    const done = () => {
      win.clearTimeout(timer);
      pending.delete(ctrl);
      port.close();
    };
    ctrl.signal.addEventListener(
      "abort",
      () => {
        fail("Request cancelled");
        done();
      },
      { once: true },
    );
    Promise.resolve()
      .then(() => {
        ctrl.signal.throwIfAborted();
        return run(JSON.parse(data.json), ctrl.signal);
      })
      .then((result) => {
        if (ctrl.signal.aborted || !root.contains(frame)) return;
        const json = JSON.stringify(result);
        if (!json || json.length > 65536) return fail("Invalid response");
        port.postMessage({ ok: true, json });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) fail("Request rejected");
      })
      .finally(done);
  };
  win.addEventListener("message", listen);
  return () => {
    win.removeEventListener("message", listen);
    root.removeAttribute("data-nxk-owner");
    for (const ctrl of pending) ctrl.abort();
  };
}
