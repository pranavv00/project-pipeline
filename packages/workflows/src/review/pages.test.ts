import { expect, it } from "vitest";
import { isPublicAddress, isReadableUrl, livePages, pageText, relevantText } from "./pages";

it.each([
  "127.0.0.1",
  "10.1.2.3",
  "172.31.0.1",
  "192.168.1.1",
  "169.254.169.254",
  "100.64.0.1",
  "0.0.0.0",
  "::1",
  "::ffff:127.0.0.1",
  "fd00::1",
  "fe80::1",
  "64:ff9b::7f00:1",
  "2002:7f00:1::",
  "not-an-address",
])("never treats %s as public", (address) => {
  expect(isPublicAddress(address)).toBe(false);
});

it.each(["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"])("reads from %s", (address) => {
  expect(isPublicAddress(address)).toBe(true);
});

it.each([
  "file:///etc/passwd",
  "ftp://example.com/",
  "http://example.com:5432/",
  "https://user:secret@example.com/",
  "http://127.0.0.1/",
  "http://2130706433/",
  "http://0x7f.1/",
  "http://[::1]/",
  "http://[::ffff:10.0.0.1]/",
])("refuses %s", (url) => {
  expect(isReadableUrl(new URL(url))).toBe(false);
});

it("gives nothing for a name that resolves inside the network", async () => {
  expect(await livePages("http://localhost/")).toBeUndefined();
  expect(await livePages("not a url")).toBeUndefined();
});

it("keeps a page's words and figures and drops its code", () => {
  const html = `<html><head><title>Hidden</title></head><body><script>var x = "9999"</script>
    <h1>Rates &amp; r&egrave;gles</h1><p>The rate fell to <b>6.5</b>%&nbsp;in 2024.</p><!-- 1234 -->
    <table><tr><td>April</td><td>₹1,200</td></tr></table></body></html>`;
  expect(pageText(html)).toBe("Rates & règles\nThe rate fell to 6.5% in 2024.\nApril ₹1,200");
});

it("cuts a long page to the parts that bear on its claims, in order", () => {
  const filler = Array.from({ length: 200 }, (_, i) => `Unrelated paragraph ${i} about gardens.`);
  const page = [...filler, "Babbage drew the engine in 1837.", ...filler, "The mill did sums."];
  const cut = relevantText(
    page.join("\n"),
    ["Babbage drew an engine in 1837", "A mill did sums"],
    400,
  );
  expect(cut.length).toBeLessThanOrEqual(400);
  expect(cut.indexOf("1837")).toBeGreaterThan(-1);
  expect(cut.indexOf("The mill did sums")).toBeGreaterThan(cut.indexOf("1837"));
  expect(relevantText("Short page", ["x"], 400)).toBe("Short page");
});
