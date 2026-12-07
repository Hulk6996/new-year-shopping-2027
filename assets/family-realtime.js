// Postgres Changes only announces a revision. The authenticated RPC remains the data source.
export function watchFamily(api, space, onChange, onStatus) {
  const endpoint = new URL("/realtime/v1/websocket", api.url);
  endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
  endpoint.search = new URLSearchParams({ apikey:api.key, vsn:"2.0.0" });
  const topic = "realtime:ny27:" + space;
  const binding = { event:"UPDATE", schema:"public", table:"ny27_space_revisions", filter:"space_id=eq." + space };
  let closed = false, socket, retry, heartbeat, joinDeadline, attempts = 0, lastRevision = 0;
  let nextRef = 0;

  function cleanTimers() {
    clearTimeout(joinDeadline);
    clearInterval(heartbeat);
  }

  function retryLater() {
    cleanTimers();
    if (closed) return;
    onStatus(false);
    const delay = Math.min(30000, 700 * 2 ** Math.min(attempts++, 6));
    retry = setTimeout(connect, delay + Math.random() * 400);
  }

  async function connect() {
    try {
      if (!navigator.onLine) { retryLater(); return; }
      let access = await api.token();
      if (closed) return;
      if (!access) { retryLater(); return; }
      const current = new WebSocket(endpoint);
      socket = current;
      const joinRef = String(++nextRef);
      let subscription, pendingPing;
      const send = (target, event, payload, ref = String(++nextRef)) =>
        current.send(JSON.stringify([target === topic ? joinRef : null,ref,target,event,payload]));
      joinDeadline = setTimeout(() => current.close(), 15000);
      current.addEventListener("open", () => {
        send(topic,"phx_join",{config:{postgres_changes:[binding]},access_token:access},joinRef);
        heartbeat = setInterval(async () => {
          if (current.readyState !== WebSocket.OPEN || pendingPing) { current.close(); return; }
          pendingPing = String(++nextRef);
          send("phoenix","heartbeat",{},pendingPing);
          try {
            const refreshed = await api.token();
            if (refreshed && refreshed !== access && current.readyState === WebSocket.OPEN) {
              access = refreshed;
              send(topic,"access_token",{access_token:access});
            }
          } catch { current.close(); }
        }, 20000);
      });
      current.addEventListener("message", ({data}) => {
        let frame;
        try { frame = JSON.parse(data); } catch { return; }
        if (closed || !Array.isArray(frame)) return;
        const [join,ref,channel,event,body] = frame;
        if (channel === "phoenix" && event === "phx_reply" && ref === pendingPing) pendingPing = undefined;
        if (channel !== topic || (join && join !== joinRef)) return;
        if (event === "phx_reply" && ref === joinRef) {
          subscription = body?.response?.postgres_changes?.[0]?.id;
          if (body?.status !== "ok" || subscription == null) current.close();
        }
        if (event === "phx_close" || event === "phx_error") current.close();
        if (event === "system" && body?.extension === "postgres_changes") {
          if (body.status !== "ok") { current.close(); return; }
          clearTimeout(joinDeadline);
          attempts = 0;
          onStatus(true);
          onChange();
        }
        if (event === "postgres_changes" && body?.ids?.includes(subscription)) {
          const revision = Number(body.data?.record?.revision);
          if (!Number.isSafeInteger(revision) || revision <= lastRevision) return;
          lastRevision = revision;
          onChange();
        }
      });
      current.addEventListener("close",retryLater,{once:true});
    } catch { retryLater(); }
  }

  connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    cleanTimers();
    socket?.close();
  };
}
