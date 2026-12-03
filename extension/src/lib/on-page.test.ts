// @vitest-environment happy-dom
import { expect, it } from "vitest";
import { readPage } from "./on-page";

it("reads a page's title, description, headings, images and schema types", () => {
  document.documentElement.lang = "en";
  document.head.innerHTML = `
    <title> Mobile Mechanic </title>
    <meta name="description" content="We come to you.">
    <link rel="canonical" href="https://example.com/">
    <script type="application/ld+json">
      {"@graph": [{"@type": "LocalBusiness"}, {"@type": ["FAQPage"]}]}
    </script>
    <script type="application/ld+json">{ not json</script>`;
  document.body.innerHTML = `
    <h1>Mobile Mechanic</h1><h2>Brakes</h2><h2>Batteries</h2>
    <img src="a.jpg" alt="Van"><img src="b.jpg">`;

  expect(readPage(document)).toMatchObject({
    title: "Mobile Mechanic",
    description: "We come to you.",
    h1: ["Mobile Mechanic"],
    h2Count: 2,
    canonical: "https://example.com/",
    robots: "",
    language: "en",
    images: 2,
    imagesWithoutAlt: 1,
    schemaTypes: ["LocalBusiness", "FAQPage"],
  });
});
