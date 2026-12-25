import { expect, test } from "@playwright/test";

// Crawlers and browsers ask for these on every site; both used to 404 in production.
test("robots.txt keeps crawlers out of the private app", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const body = await res.text();
  expect(body).toMatch(/User-Agent: \*/i);
  expect(body).toMatch(/^Disallow: \/$/m);
});

test("favicon.ico is served without signing in", async ({ request }) => {
  const res = await request.get("/favicon.ico", { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toMatch(/icon/);
});
