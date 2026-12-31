// Tailwind build for this site. After adding new Tailwind classes, rebuild css/tailwind.css:
//   npx tailwindcss@3.4.17 -c tailwind.config.js -o css/tailwind.css --minify
module.exports = Object.assign({
  content: ["./*.html", "./*/index.html", "./blogs/*.html", "./js/**/*.js", "./scripts/*.mjs"],
}, {
        theme: {
          extend: {
            colors: {
              ink: "#1B2230",
              slate: "#4D5668",
              mist: "#8B95A8",
              line: "#E4E8EF",
              paper: "#FCFBF8",
              cream: "#F5F1EA",
              soft: "#DCE8F3",
              deep: "#1D3461",
              sky: "#7AA8D6",
              warm: "#C9A66B",
            },
            fontFamily: {
              display: ["Fraunces", "serif"],
              sans: ["Inter", "system-ui", "sans-serif"],
            },
          },
        },
      });
