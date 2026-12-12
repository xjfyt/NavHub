const filter = document.querySelector("aside input");
filter.addEventListener("input", () => {
  for (const a of document.querySelectorAll("nav a"))
    a.hidden = !a.textContent
      .toLowerCase()
      .includes(filter.value.trim().toLowerCase());
});
