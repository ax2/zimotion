// Inlined into the local handoff only. Never evaluate project code or load data files.
for (const unit of document.querySelectorAll<HTMLElement>("[data-playback]")) {
  const video = unit.querySelector("video")!;
  const list = unit.querySelector<HTMLElement>(".cues");
  const poster = unit.querySelector<HTMLElement>(".poster")!;
  const buttons = Array.from(
    unit.querySelectorAll<HTMLButtonElement>("button[data-seconds]"),
  );
  const ready = () => {
    for (const button of buttons) button.disabled = false;
  };
  const failure = () => {
    for (const button of buttons) button.disabled = true;
    unit.querySelector<HTMLElement>(".error")!.hidden = false;
  };
  const update = () => {
    if (!poster.hidden) return;
    for (const button of buttons) {
      const active =
        video.currentTime >= Number(button.dataset.seconds) &&
        video.currentTime < Number(button.dataset.end);
      if (!active) {
        button.removeAttribute("aria-current");
      } else if (!button.hasAttribute("aria-current")) {
        button.setAttribute("aria-current", "true");
        if (list && list.scrollHeight > list.clientHeight) {
          const offset = button.offsetTop - list.scrollTop;
          if (offset < 0 || offset + button.offsetHeight > list.clientHeight)
            list.scrollTop = button.offsetTop;
        }
      }
    }
  };
  const showTimeline = () => {
    poster.hidden = true;
    update();
  };
  video.addEventListener("play", () => {
    showTimeline();
    for (const other of document.querySelectorAll("video"))
      if (other !== video) other.pause();
  });
  video.addEventListener("error", failure);
  video.addEventListener("seeking", showTimeline);
  if (!video.paused || video.currentTime > 0) showTimeline();
  if (video.error) failure();
  if (!buttons.length) continue;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      // Seek one tenth of a frame inside the interval to avoid rounding to the preceding frame.
      video.currentTime =
        Number(button.dataset.seconds) + Number(unit.dataset.frameSeconds) / 10;
      showTimeline();
    });
  }
  video.addEventListener("loadedmetadata", ready);
  if (video.readyState >= 1 && !video.error) ready();
  video.addEventListener("timeupdate", update);
  video.addEventListener("seeked", update);
}
