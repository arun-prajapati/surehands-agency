/* Moved out of an inline <script> so the page works under a CSP without 'unsafe-inline' (28 Dec 2026). */
      document.getElementById("yr").textContent = new Date().getFullYear();

      const nav = document.getElementById("nav");
      window.addEventListener(
        "scroll",
        () => {
          window.scrollY > 12
            ? nav.classList.add("scrolled")
            : nav.classList.remove("scrolled");
        },
        { passive: true },
      );

      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((e) => {
            if (e.isIntersecting) {
              e.target.classList.add("in");
              io.unobserve(e.target);
            }
          });
        },
        { threshold: 0.08, rootMargin: "0px 0px -40px 0px" },
      );
      document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    
