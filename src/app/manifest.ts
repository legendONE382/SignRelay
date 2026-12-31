import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "SignRelay — Sign in your language. Send with confidence.",
    short_name: "SignRelay",
    description:
      "Record an ASL message, review and approve the English translation, then send it through your own Email or WhatsApp.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f6f3ed",
    theme_color: "#10254a",
    lang: "en",
    dir: "ltr",
    categories: ["business", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "Start a support request",
        short_name: "New request",
        url: "/customer/new",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Open support inbox",
        short_name: "Inbox",
        url: "/inbox",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
    screenshots: [
      {
        src: "/signrelay-review.png",
        sizes: "992x477",
        type: "image/png",
        form_factor: "wide",
        label: "Reviewing an ASL recording beside the English draft before approving it",
      },
    ],
  };
}
