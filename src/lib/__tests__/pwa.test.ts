import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

const root = process.cwd();

describe("PWA manifest", () => {
  const app = manifest();

  it("declares an installable standalone app", () => {
    expect(app.name).toBeTruthy();
    expect(app.short_name).toBe("SignRelay");
    expect(app.start_url).toBe("/");
    expect(app.scope).toBe("/");
    expect(app.display).toBe("standalone");
    expect(app.theme_color).toBeTruthy();
    expect(app.background_color).toBeTruthy();
  });

  it("ships 192, 512 and maskable icons that exist on disk", () => {
    const icons = app.icons ?? [];
    expect(icons.some((icon) => icon.sizes === "192x192")).toBe(true);
    expect(icons.some((icon) => icon.sizes === "512x512" && icon.purpose === "any")).toBe(true);
    expect(icons.some((icon) => icon.purpose === "maskable")).toBe(true);

    for (const icon of icons) {
      expect(existsSync(join(root, "public", icon.src))).toBe(true);
    }
  });

  it("references a screenshot that exists on disk", () => {
    for (const shot of app.screenshots ?? []) {
      expect(existsSync(join(root, "public", shot.src))).toBe(true);
    }
  });

  it("ships the service worker and offline shell", () => {
    for (const file of ["public/sw.js", "public/offline.html"]) {
      expect(statSync(join(root, file)).size).toBeGreaterThan(0);
    }
  });
});
