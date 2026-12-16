// 读取语言优先从 sessionStorage 中获取，否则默认 zh
let currentLang = sessionStorage.getItem("lang") || "zh";

// value 1 对应 zh，2 对应 en
const langMap = {
  1: "zh",
  2: "en",
};

// 渲染所有文本
function renderI18n() {
  const dict = translations[currentLang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (dict[key]) {
      el.setAttribute("placeholder", dict[key]);
    }
  });

  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (dict[key]) {
      el.setAttribute("title", dict[key]);
    }
  });

  // 设置下拉选项为当前语言
  const langValue = Object.keys(langMap).find(
    (k) => langMap[k] === currentLang
  );
  if (langValue) {
    document.querySelector("#langSelect").value = langValue;
  }
}

// 初始渲染
renderI18n();

function appendWithI18n(dom, containerId) {
  const node = dom instanceof jQuery ? dom[0] : dom;

  if (containerId) {
    const container = document.getElementById(containerId);
    if (container) {
      container.appendChild(node);
    } else {
      console.warn(
        "Container not found:",
        containerId,
        "Appending to body instead."
      );
      document.body.appendChild(node);
    }
  } else {
    document.body.appendChild(node);
  }

  renderI18n();
}

// 监听语言切换并存储 sessionStorage
document.querySelector("#langSelect").addEventListener("change", function () {
  const val = this.value;
  currentLang = langMap[val] || "zh";
  sessionStorage.setItem("lang", currentLang); // 存储语言设置
  renderI18n();
});
