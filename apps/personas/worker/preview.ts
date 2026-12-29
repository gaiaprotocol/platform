/**
 * All that the Worker of the preview does itself (preview.jsonc). It has nothing but the files of
 * the app, and gives browsers its page for any address that they open. A file that is not there any
 * more must not look like the page: browsers would keep it under that name for a year.
 */
export default {
  fetch: () => new Response("Not found", { status: 404 }),
} satisfies ExportedHandler;
