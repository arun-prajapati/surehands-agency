# Blog pages

`/blogs/<slug>.html` and the `/blogs/` entries in `sitemap.xml` are generated from the Le Meow blog API
by `scripts/generate-blog-pages.mjs`. Don't edit them by hand.

When a post is published or edited in the CMS, in this folder run:

    node scripts/generate-blog-pages.mjs

then commit `blogs/` and `sitemap.xml`, push and deploy.
If the API returns no posts, the script changes nothing and exits with an error.
