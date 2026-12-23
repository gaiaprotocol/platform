/** Stands in for gaia-api in the tests: it knows one god. */
export default {
  fetch(request: Request): Response {
    if (new URL(request.url).pathname !== "/gods/1")
      return Response.json({ error: "No such god" }, { status: 404 });
    return Response.json({
      id: 1,
      type: "Stone",
      gender: "Woman",
      parts: { Body: "Chiton" },
      image: "https://god-images.gaia.cc/1/test.png",
      thumbnail: "https://god-images.gaia.cc/1/test.jpg",
      owner: null,
      changedAt: null,
    });
  },
};
