// 读取语言优先从 sessionStorage 中获取，否则默认 zh
let currentLang = sessionStorage.getItem("lang") || "zh";
// 存储值可能来自旧版本或被手工改动，不是词典里登记的语言时按中文处理
if (!translations[currentLang]) currentLang = "zh";

// value 1 对应 zh，2 对应 en
const langMap = {
  1: "zh",
  2: "en",
};

// 渲染所有文本。传入 scope（DOM 元素）时只渲染该范围内的元素，用于动态新增的局部内容，
// 避免整页重渲染时把 SDK 组件里被代码动态改过的文字重置掉
function renderI18n(scope = document) {
  const dict = translations[currentLang];
  // querySelectorAll 只匹配后代节点；scope 自身带 data-i18n* 属性时也纳入处理
  const queryAll = (selector) => {
    const list = Array.from(scope.querySelectorAll(selector));
    if (scope.nodeType === 1 && scope.matches(selector)) list.unshift(scope);
    return list;
  };
  queryAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  queryAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (dict[key]) {
      el.setAttribute("placeholder", dict[key]);
    }
  });

  queryAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (dict[key]) {
      el.setAttribute("title", dict[key]);
    }
  });

  // 其余属性：optgroup 的 label（data-i18n-label）、图标按钮的 aria-label（data-i18n-aria-label）
  ["label", "aria-label"].forEach((attr) => {
    const attrKey = `data-i18n-${attr}`;
    queryAll(`[${attrKey}]`).forEach((el) => {
      const key = el.getAttribute(attrKey);
      if (dict[key]) {
        el.setAttribute(attr, dict[key]);
      }
    });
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
  // 通知页面里动态生成的文案（如 alert 提示、代码回显区的占位说明）按新语言重新渲染
  document.dispatchEvent(new Event("langchange"));
});
