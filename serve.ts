// Static SPA server for the built Confucius frontend.
// TODO: replace with the real server entry once the API lands.
const root = new URL("./dist", import.meta.url).pathname;
const port = Number(process.env.PORT ?? 3000);

Bun.serve({
  port,
  hostname: "0.0.0.0",
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = Bun.file(root + path);
    if (await file.exists()) return new Response(file);
    // SPA fallback for client routes
    return new Response(Bun.file(root + "/index.html"));
  },
});
console.log(`confucius listening on :${port}`);
