const validPages = ["aujourd-hui", "semaine", "progression", "reglages"];
const pages = document.querySelectorAll(".page");
const pageTitle = document.querySelector("#page-title");
const navigationLinks = document.querySelectorAll("[data-page]");

function showPage(pageId) {
  const selectedPage = validPages.includes(pageId) ? pageId : validPages[0];

  pages.forEach((page) => {
    const isSelected = page.id === selectedPage;
    page.hidden = !isSelected;
    page.classList.toggle("is-active", isSelected);
  });

  navigationLinks.forEach((link) => {
    const isSelected = link.dataset.page === selectedPage;
    link.classList.toggle("is-active", isSelected);

    if (isSelected) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });

  const activePage = document.getElementById(selectedPage);
  pageTitle.textContent = activePage.dataset.title;
  document.title = `${activePage.dataset.title} · Dayblock`;
}

function showPageFromHash() {
  showPage(window.location.hash.slice(1));
}

window.addEventListener("hashchange", showPageFromHash);
showPageFromHash();
