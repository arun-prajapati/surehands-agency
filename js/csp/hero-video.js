/* Moved out of an inline <script> so the page works under a CSP without 'unsafe-inline' (28 Dec 2026). */
      // Hero background video autoplay with an iOS/Safari interaction fallback.
      (() => {
        const video = document.getElementById("heroBgVideo");
        if (!video) return;

        const interactionEvents = ["touchstart", "pointerdown", "click"];
        let interactionListenersAttached = false;
        let playAttempt = null;

        video.muted = true;
        video.defaultMuted = true;
        video.playsInline = true;
        video.setAttribute("playsinline", "");
        video.setAttribute("webkit-playsinline", "");

        const removeInteractionListeners = () => {
          if (!interactionListenersAttached) return;

          interactionEvents.forEach((eventName) => {
            document.removeEventListener(eventName, handleInteraction, true);
          });
          interactionListenersAttached = false;
        };

        const addInteractionListeners = () => {
          if (interactionListenersAttached) return;

          interactionEvents.forEach((eventName) => {
            document.addEventListener(eventName, handleInteraction, {
              capture: true,
              passive: true,
            });
          });
          interactionListenersAttached = true;
        };

        const attemptPlayback = () => {
          if (!video.paused) {
            removeInteractionListeners();
            return Promise.resolve(true);
          }

          if (playAttempt) return playAttempt;

          video.muted = true;

          try {
            const result = video.play();
            playAttempt = Promise.resolve(result)
              .then(() => {
                removeInteractionListeners();
                return true;
              })
              .catch(() => {
                addInteractionListeners();
                return false;
              })
              .then((didPlay) => {
                playAttempt = null;
                return didPlay;
              });
          } catch (_error) {
            addInteractionListeners();
            return Promise.resolve(false);
          }

          return playAttempt;
        };

        function handleInteraction() {
          void attemptPlayback();
        }

        video.addEventListener("playing", removeInteractionListeners);
        void attemptPlayback();

        document.addEventListener("visibilitychange", () => {
          if (!document.hidden && video.paused) {
            void attemptPlayback();
          }
        });

        window.addEventListener("pageshow", () => {
          if (video.paused) {
            void attemptPlayback();
          }
        });
      })();
    
