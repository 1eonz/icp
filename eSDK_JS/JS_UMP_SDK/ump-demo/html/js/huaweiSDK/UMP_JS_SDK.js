var sdkVersion = "026.100.090";

// ================================== UIManager：组件化配置管理器 ==================================
// 负责管理 SDK 各弹窗组件的样式配置，完全基于实例 ID（非类型 ID）进行控制。
// 单实例组件使用固定 ID（如 "ump-sdk-video-out-dialog"），多实例组件使用 "Type[n]" 格式（如 "ump-sdk-voice-out-dialog[0]"）。
// 配置优先级：业务方法传入的 style 参数 > ump.ui.setStyle 设置的值 > SDK 默认值。
class UIManager {
  constructor(sdk) {
    this.sdk = sdk; // 持有 UMPSDK 实例引用，用于访问 DOM 等运行时对象

    // 单实例组件 ID 清单（固定 ID，全局唯一，与 DOM id 前缀一致）
    this.singleInstanceIds = [
      "ump-sdk-video-out-dialog", // 视频通话弹窗
      "ump-sdk-caller-card", // 来电卡片
    ];

    // 多实例组件类型清单（每个类型可存在多个实例，用索引区分）
    // type 与组件 DOM id 前缀保持一致，data-ui-id="<type>[<index>]" 与配置 ID 完全匹配
    this.multiInstanceTypes = [
      "ump-sdk-voice-out-dialog", // 语音通话弹窗（支持半双工多窗口并存）
      "ump-sdk-monitor-out-dialog", // 视频监控弹窗
      "ump-sdk-group-card", // 群组卡片
      "ump-sdk-metting-out-dialog", // 会议弹窗
      "ptz-wrap", // PTZ 云台面板
      "ump-sdk-message", // 顶部消息提示
    ];

    // 各组件默认值清单（集中维护，改造后作为各 ID 的初始配置，客户可覆盖）
    this.uiDefaults = {
      "ump-sdk-voice-out-dialog": {
        tipFontSize: 14,
        titleFontSize: 16,
        closeSize: 36,
        halfDialBtnMarginRight: 10,
        timerInterval: 1000, // 通话计时间隔(ms)
        position: "bottom-right",
        offsetX: 0,
        offsetY: 0,
        width: "260px",
        height: "180px",
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-video-out-dialog": {
        tipFontSize: 14,
        titleFontSize: 16,
        closeSize: 36,
        volumeDefault: 50,
        resolution: { width: 800, height: 450 },
        fullscreenResolution: { width: 1920, height: 1080 },
        position: "bottom-right",
        offsetX: 0,
        offsetY: 0,
        width: "320px",
        height: "240px",
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-caller-card": {
        tipFontSize: 14,
        titleFontSize: 16,
        closeSize: 36,
        videoAnswerResolution: { width: 800, height: 450 },
        position: "top-right",
        offsetX: 0,
        offsetY: 0,
        width: "260px",
        height: "180px",
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-monitor-out-dialog": {
        tipFontSize: 14,
        resolution: { width: 800, height: 450 },
        fullscreenResolution: { width: 1920, height: 1080 },
        muteVolume: 0,
        unmuteVolume: 100,
        timerInterval: 1000, // 通话计时间隔(ms)
        position: "top-left",
        offsetX: 0,
        offsetY: 0,
        width: "320px",
        height: "240px",
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-group-card": {
        width: "260px",
        height: "auto",
        contentBoxSize: 70,
        contentSize: 60,
        collapseSize: 70,
        iconSize: 16,
        iconColor: "#ffffff",
        position: "bottom-left",
        offsetX: 0,
        offsetY: 0,
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-metting-out-dialog": {
        resolution: { width: 800, height: 450 },
        fullscreenResolution: { width: 1920, height: 1080 },
        bgColorFallback: "#044069",
        // 头部/底部相对弹窗主体的外凸偏移（px）：
        // 0 = 不外凸，正常作为 flex 子元素内嵌在卡片内（默认）
        // 正值 = 向外凸出主体边界；负值 = 覆盖到主体上
        // 应用到 .ump-sdk-metting-headerInfo 的 margin-top / .ump-sdk-metting-footerActive 的 margin-bottom
        headerTop: 0,
        footerBottom: 0,
        attendeePanelWidth: 220,
        attendeePanelExpandedWidth: 1020,
        position: "bottom-right",
        offsetX: 0,
        offsetY: 0,
        width: "800px",
        /* 弹窗高度 = 头部50 + 画面区450 + 底部100 */
        height: "600px",
        bgColor: "#044069",
        borderColor: "#1a1a1a",
      },
      "ptz-wrap": {
        speedMin: 1,
        speedMax: 10,
        speedDefault: 5,
        zoomLevelDefault: 50,
        zoomTrackFillHeight: "50%",
        // 以下位置/尺寸/外观字段仅在 mock 场景（独立浮层）下生效；
        // 真实组件中 ptz-wrap 是 .ump-sdk-monitor-card 内部绝对定位子元素，由 CSS 决定布局，不读取这些字段
        position: "bottom-right",
        offsetX: 0,
        offsetY: 0,
        width: "260px",
        height: "320px",
        bgColor: "rgba(14, 18, 28, 0.82)",
        borderColor: "#1a1a1a",
      },
      "ump-sdk-message": {
        duration: 3000,
        offsetTop: 40,
        firstTop: 40,
        position: "top-center",
        offsetX: 0,
        offsetY: 0,
      },
    };

    // 单实例组件的用户覆盖配置（仅存储客户通过 setStyle 设置的属性，未覆盖的属性使用默认值）
    // 结构：{ "ump-sdk-voice-out-dialog": { bgColor: "#ff0000" }, ... }
    this.singleOverrides = {};

    // 多实例组件的实例列表与用户覆盖配置
    // 结构：{ "ump-sdk-monitor-out-dialog": [{ index:0, target:"1001", dom:$el, overrides:{} }], ... }
    // 索引回收：实例关闭后其索引立即释放，新实例优先复用最小可用索引
    this.multiInstances = {};

    // 多实例组件的事前预设配置（实例创建前通过 setStyle 预设的配置）
    // 结构：{ "ump-sdk-monitor-out-dialog": { 0: { bgColor:"#ff0000" }, 1: {...} }, ... }
    this.multiPresets = {};
  }

  // ============ ID 解析与索引管理 ============

  /**
   * 解析实例 ID，区分单实例/多实例
   * @param {string} id 实例 ID，如 "ump-sdk-video-out-dialog" 或 "ump-sdk-voice-out-dialog[0]"
   * @returns {{ isMulti:boolean, type:string, index:number|null }}
   */
  _parseId(id) {
    if (typeof id !== "string" || !id) {
      return { isMulti: false, type: "", index: null };
    }
    const match = id.match(/^(.+)\[(\d+)\]$/);
    if (match) {
      return { isMulti: true, type: match[1], index: parseInt(match[2], 10) };
    }
    return { isMulti: false, type: id, index: null };
  }

  /**
   * 判断类型是否合法（单实例或已注册的多实例类型）
   */
  _isValidType(type) {
    return (
      this.singleInstanceIds.indexOf(type) !== -1 ||
      this.multiInstanceTypes.indexOf(type) !== -1
    );
  }

  /**
   * 判断 ID 是否为单实例组件
   */
  _isSingleInstance(id) {
    return this.singleInstanceIds.indexOf(id) !== -1;
  }

  /**
   * 多实例组件：分配下一个索引（从 0 开始的最小可用索引，索引回收复用）
   * 索引回收规则：实例关闭后其索引立即释放，新实例优先复用最小可用索引
   * 例：当前活跃索引 [0,2] → 返回 1；当前活跃索引 [0,1,2] → 返回 3
   * 这样用户预设的 [0]/[1] 等样式在每次创建对应位置的实例时都能生效
   */
  _nextIndex(type) {
    const list = this.multiInstances[type] || [];
    if (list.length === 0) return 0;
    const usedIndexes = new Set(list.map((item) => item.index));
    let i = 0;
    while (usedIndexes.has(i)) i++;
    return i;
  }

  // ============ 位置计算 ============

  /**
   * 根据 position/offsetX/offsetY 计算 CSS 定位样式
   * @param {string} position 锚定位置
   * @param {number} offsetX 水平偏移（px）
   * @param {number} offsetY 垂直偏移（px）
   * @returns {Object} CSS 样式对象，包含 left/top/right/bottom 等
   */
  _calcPosition(position, offsetX, offsetY) {
    const x = Number(offsetX) || 0;
    const y = Number(offsetY) || 0;
    // 默认清掉居中定位用的 transform / margin-left，避免从 top-center/bottom-center
    // 切回 top-left 等非居中定位时这两个属性残留（jQuery .css 是浅合并不会自动清除）
    const css = { position: "fixed", transform: "none", marginLeft: "0" };

    switch (position) {
      case "top-left":
        // 距左边缘 x，距顶部 y
        css.left = x + "px";
        css.top = y + "px";
        css.right = "auto";
        css.bottom = "auto";
        break;
      case "top-right":
        // 距右边缘 x，距顶部 y
        css.right = x + "px";
        css.top = y + "px";
        css.left = "auto";
        css.bottom = "auto";
        break;
      case "bottom-left":
        // 距左边缘 x，距底部 y
        css.left = x + "px";
        css.bottom = y + "px";
        css.right = "auto";
        css.top = "auto";
        break;
      case "bottom-right":
        // 距右边缘 x，距底部 y
        css.right = x + "px";
        css.bottom = y + "px";
        css.left = "auto";
        css.top = "auto";
        break;
      case "top-center":
        // 顶部居中：水平方向用 transform 实现，offsetX 为额外偏移
        css.left = "50%";
        css.top = y + "px";
        css.right = "auto";
        css.bottom = "auto";
        css.transform = "translateX(-50%)";
        css.marginLeft = x !== 0 ? x + "px" : "0";
        break;
      case "bottom-center":
        // 底部居中：同上
        css.left = "50%";
        css.bottom = y + "px";
        css.right = "auto";
        css.top = "auto";
        css.transform = "translateX(-50%)";
        css.marginLeft = x !== 0 ? x + "px" : "0";
        break;
      default:
        // 未知 position，默认右下角
        css.right = x + "px";
        css.bottom = y + "px";
        css.left = "auto";
        css.top = "auto";
        break;
    }
    return css;
  }

  /**
   * 深合并两个对象（b 覆盖 a，支持嵌套对象如 resolution）
   * 注意：b 中值为 undefined 的属性会被跳过，不覆盖 a 中的值
   *       这是为了兼容业务方法传入的 style 对象中包含 undefined 字段的场景
   *       （如 demo 中 bgColor: undefined 不应覆盖 UIManager 配置的值）
   */
  _mergeDeep(a, b) {
    if (!a) return b ? JSON.parse(JSON.stringify(b)) : {};
    if (!b) return JSON.parse(JSON.stringify(a));
    const result = JSON.parse(JSON.stringify(a));
    for (const key in b) {
      // 跳过 undefined 和空字符串 ""，避免业务方法中未设置的字段（传 undefined 或 ""）覆盖 UIManager 已有配置
      // 例如 demo 中 metting.dial 传入 { width: "", height: "", ... }，空字符串在 _mergeDeep 中应视为"未设置"，不应覆盖 presets 的 "400px"
      if (b[key] === undefined || b[key] === "") continue;
      if (b[key] === null) {
        result[key] = null;
        continue;
      }
      if (
        b[key] &&
        typeof b[key] === "object" &&
        !Array.isArray(b[key]) &&
        result[key] &&
        typeof result[key] === "object" &&
        !Array.isArray(result[key])
      ) {
        result[key] = this._mergeDeep(result[key], b[key]);
      } else {
        result[key] = b[key];
      }
    }
    return result;
  }

  // ============ 配置读取（内部使用，供各组件创建时获取合并后的配置） ============

  /**
   * 获取单实例组件的完整配置（默认值 + 用户覆盖）
   * @param {string} id 单实例组件 ID，如 "ump-sdk-video-out-dialog"
   * @returns {Object} 合并后的完整配置
   */
  _getSingleConfig(id) {
    const defaults = this.uiDefaults[id] || {};
    const overrides = this.singleOverrides[id] || {};
    return this._mergeDeep(defaults, overrides);
  }

  /**
   * 获取多实例组件某个实例的完整配置（默认值 + 事前预设 + 事后覆盖）
   * @param {string} type 多实例组件类型，如 "ump-sdk-monitor-out-dialog"
   * @param {number} index 实例索引
   * @returns {Object} 合并后的完整配置
   */
  _getMultiConfig(type, index) {
    const defaults = this.uiDefaults[type] || {};
    const presets = (this.multiPresets[type] || {})[index] || {};
    const instance = this._findInstance(type, index);
    const overrides = instance ? instance.overrides : {};
    // 优先级：defaults < presets[index] < overrides（具体索引与实时覆盖仍优先）
    return this._mergeDeep(
      defaults,
      this._mergeDeep(presets, overrides)
    );
  }

  /**
   * 在多实例数组中查找指定索引的实例
   */
  _findInstance(type, index) {
    const list = this.multiInstances[type] || [];
    return list.find((item) => item.index === index) || null;
  }

  // ============ 实例注册（内部使用，供组件创建/销毁时调用） ============

  /**
   * 注册多实例组件的新实例（组件创建时由 SDK 内部调用）
   * @param {string} type 组件类型，如 "ump-sdk-monitor-out-dialog"
   * @param {string} target 对端标识（被叫号码/grpid/confId 等）
   * @param {Object} dom 组件的 jQuery DOM 对象
   * @returns {number} 分配的实例索引
   */
  _registerInstance(type, target, dom) {
    if (this.multiInstanceTypes.indexOf(type) === -1) {
      console.warn("[UIManager] 未知的多实例组件类型:", type);
      return -1;
    }
    if (!this.multiInstances[type]) {
      this.multiInstances[type] = [];
    }
    const index = this._nextIndex(type);
    this.multiInstances[type].push({
      index: index,
      target: target,
      dom: dom,
      overrides: {},
    });
    return index;
  }

  /**
   * 注销多实例组件的实例（组件关闭时由 SDK 内部调用）
   * 从数组移除后，被占用的索引立即释放，下次 _nextIndex 会优先复用
   */
  _unregisterInstance(type, index) {
    const list = this.multiInstances[type] || [];
    const i = list.findIndex((item) => item.index === index);
    if (i !== -1) {
      list.splice(i, 1);
    }
  }

  /**
   * 根据对端标识查找多实例组件的实例（用于事件回调时定位实例）
   */
  _findInstanceByTarget(type, target) {
    const list = this.multiInstances[type] || [];
    return list.find((item) => item.target === target) || null;
  }

  // ============ 对外 API（8 个） ============

  /**
   * 设置单个组件样式
   * @param {string} id 实例 ID，如 "ump-sdk-video-out-dialog" 或 "ump-sdk-voice-out-dialog[0]"
   * @param {Object} styleConfig 样式配置对象
   */
  setStyle(id, styleConfig) {
    if (typeof id !== "string" || !id) {
      console.warn("[UIManager] setStyle: id 不能为空");
      return;
    }
    if (!styleConfig || typeof styleConfig !== "object") {
      console.warn("[UIManager] setStyle: styleConfig 必须是对象");
      return;
    }

    const parsed = this._parseId(id);
    if (parsed.isMulti) {
      // 多实例组件
      const type = parsed.type;
      const index = parsed.index;
      if (this.multiInstanceTypes.indexOf(type) === -1) {
        console.warn("[UIManager] setStyle: 未知的多实例组件类型:", type);
        return;
      }
      const instance = this._findInstance(type, index);
      // 统一持久化到 presets：无论实例是否已创建，都保存配置。
      // 这样「事后配置」在实例关闭后也不会丢失，下次创建新实例时仍会生效（含 position 等）。
      if (!this.multiPresets[type]) {
        this.multiPresets[type] = {};
      }
      this.multiPresets[type][index] = this._mergeDeep(
        this.multiPresets[type][index] || {},
        styleConfig
      );
      if (instance) {
        // 实例已存在（事后配置）：合并覆盖配置并实时刷新 DOM
        instance.overrides = this._mergeDeep(instance.overrides, styleConfig);
        this._applyStyleToDom(type, instance, styleConfig);
      }
    } else {
      // 单实例组件
      if (this.singleInstanceIds.indexOf(parsed.type) === -1) {
        console.warn("[UIManager] setStyle: 未知的单实例组件 ID:", parsed.type);
        return;
      }
      this.singleOverrides[parsed.type] = this._mergeDeep(
        this.singleOverrides[parsed.type] || {},
        styleConfig
      );
      // 实时刷新已显示的组件
      this._applyStyleToSingleDom(parsed.type, styleConfig);
    }
  }

  /**
   * 批量设置多个组件样式
   * @param {Object} styleMap { id: styleConfig, ... }
   */
  setStyles(styleMap) {
    if (!styleMap || typeof styleMap !== "object") {
      console.warn("[UIManager] setStyles: styleMap 必须是对象");
      return;
    }
    for (const id in styleMap) {
      this.setStyle(id, styleMap[id]);
    }
  }

  /**
   * 获取单个组件当前样式（默认值 + 用户覆盖的合并结果）
   * @param {string} id 实例 ID
   * @returns {Object} 完整的样式配置
   */
  getStyle(id) {
    const parsed = this._parseId(id);
    if (parsed.isMulti) {
      return this._getMultiConfig(parsed.type, parsed.index);
    }
    return this._getSingleConfig(parsed.type);
  }

  /**
   * 获取所有组件当前样式
   * @returns {Object} { id: styleConfig, ... }
   */
  getAllStyles() {
    const result = {};
    // 单实例组件
    this.singleInstanceIds.forEach((id) => {
      result[id] = this._getSingleConfig(id);
    });
    // 多实例组件（仅返回已存在实例 + 已预设的配置）
    this.multiInstanceTypes.forEach((type) => {
      const instances = this.multiInstances[type] || [];
      instances.forEach((instance) => {
        result[`${type}[${instance.index}]`] = this._getMultiConfig(
          type,
          instance.index
        );
      });
      // 包含事前预设但尚未创建实例的配置
      const presets = this.multiPresets[type] || {};
      for (const indexStr in presets) {
        const index = parseInt(indexStr, 10);
        const exists = instances.find((item) => item.index === index);
        if (!exists) {
          result[`${type}[${index}]`] = this._getMultiConfig(type, index);
        }
      }
    });
    return result;
  }

  /**
   * 重置单个组件为默认样式
   * @param {string} id 实例 ID
   */
  resetStyle(id) {
    const parsed = this._parseId(id);
    if (parsed.isMulti) {
      const type = parsed.type;
      const index = parsed.index;
      // 收集 attrs：来自事前预设 + 实例覆盖链上累积的全部自定义属性，
      // reset 时需把它们从 DOM 上移除（attr 是增量添加，不会被 _applyStyleToDom 清掉）
      const presetAttrs = (this.multiPresets[type] && this.multiPresets[type][index] && this.multiPresets[type][index].attrs) || {};
      const instance = this._findInstance(type, index);
      const overrideAttrs = (instance && instance.overrides && instance.overrides.attrs) || {};
      const attrsToRemove = Object.keys(Object.assign({}, presetAttrs, overrideAttrs));
      // 清除事前预设
      if (this.multiPresets[type]) {
        delete this.multiPresets[type][index];
      }
      // 清除实例的覆盖配置并刷新 DOM
      if (instance) {
        instance.overrides = {};
        const defaultConfig = this._buildResetDefaultConfig(type, instance);
        this._applyStyleToDom(type, instance, defaultConfig);
        // 在 _applyStyleToDom 重刷默认样式后再移除 attrs，避免默认 attrs（若有）被误删
        if (attrsToRemove.length && instance.dom) {
          const $d = instance.dom.jquery ? instance.dom : $(instance.dom);
          $d.removeAttr(attrsToRemove.join(" "));
        }
      }
    } else {
      const type = parsed.type;
      // 收集单实例已累积的 attrs
      const overrideAttrs = (this.singleOverrides[type] && this.singleOverrides[type].attrs) || {};
      const attrsToRemove = Object.keys(overrideAttrs);
      if (this.singleOverrides[type]) {
        delete this.singleOverrides[type];
      }
      // 刷新已显示的组件为默认值
      const defaultConfig = this.uiDefaults[type] || {};
      this._applyStyleToSingleDom(type, defaultConfig);
      // 移除累积的自定义属性（DOM 上的残留）
      if (attrsToRemove.length) {
        const dom = this.sdk._getSingleDom ? this.sdk._getSingleDom(type) : null;
        if (dom) {
          const $d = dom.jquery ? dom : $(dom);
          $d.removeAttr(attrsToRemove.join(" "));
        }
      }
    }
  }

  /**
   * 重置所有组件为默认样式
   */
  resetAll() {
    // 多实例组件：先收集每个实例的 attrs，再清空 overrides / presets，最后刷样式 + 移除 attrs
    this.multiInstanceTypes.forEach((type) => {
      const list = this.multiInstances[type] || [];
      list.forEach((instance) => {
        // 收集 attrs（reset 前先取，下面会清空 overrides）
        const overrideAttrs = (instance.overrides && instance.overrides.attrs) || {};
        const attrsToRemove = Object.keys(overrideAttrs);
        instance.overrides = {};
        const defaultConfig = this._buildResetDefaultConfig(type, instance);
        this._applyStyleToDom(type, instance, defaultConfig);
        if (attrsToRemove.length && instance.dom) {
          const $d = instance.dom.jquery ? instance.dom : $(instance.dom);
          $d.removeAttr(attrsToRemove.join(" "));
        }
      });
    });
    // 清除多实例预设
    this.multiPresets = {};
    // 单实例组件：先收集每个 ID 的 attrs，再清空 singleOverrides，最后刷样式 + 移除 attrs
    // 注意：必须先取 attrs 再清 singleOverrides，否则读不到累积的自定义属性
    const singleAttrsMap = {};
    this.singleInstanceIds.forEach((id) => {
      singleAttrsMap[id] = Object.keys((this.singleOverrides[id] && this.singleOverrides[id].attrs) || {});
    });
    // 清除单实例覆盖
    this.singleOverrides = {};
    this.singleInstanceIds.forEach((id) => {
      const defaultConfig = this.uiDefaults[id] || {};
      this._applyStyleToSingleDom(id, defaultConfig);
      const attrsToRemove = singleAttrsMap[id] || [];
      if (attrsToRemove.length) {
        const dom = this.sdk._getSingleDom ? this.sdk._getSingleDom(id) : null;
        if (dom) {
          const $d = dom.jquery ? dom : $(dom);
          $d.removeAttr(attrsToRemove.join(" "));
        }
      }
    });
  }

  /**
   * 构建重置时使用的默认配置
   * 内嵌模式（如监控嵌入容器）下，宽高默认值应为 100%，与创建时保持一致，
   * 避免重置后从 100% 被错误地还原为 uiDefaults 中的固定像素值（如 320px/240px）
   */
  _buildResetDefaultConfig(type, instance) {
    const defaults = this.uiDefaults[type] || {};
    if (instance && instance.skipPosition) {
      return Object.assign({}, defaults, { width: "100%", height: "100%" });
    }
    return defaults;
  }

  /**
   * 获取所有可用组件 ID
   * @returns {Array} 组件 ID 列表
   */
  getIds() {
    const ids = [];
    // 单实例组件固定 ID
    this.singleInstanceIds.forEach((id) => ids.push(id));
    // 多实例组件：已存在实例 + 已预设的索引
    this.multiInstanceTypes.forEach((type) => {
      const instances = this.multiInstances[type] || [];
      const existingIndexes = new Set();
      instances.forEach((instance) => {
        ids.push(`${type}[${instance.index}]`);
        existingIndexes.add(instance.index);
      });
      // 已预设但尚未创建实例的索引
      const presets = this.multiPresets[type] || {};
      for (const indexStr in presets) {
        const index = parseInt(indexStr, 10);
        if (!existingIndexes.has(index)) {
          ids.push(`${type}[${index}]`);
        }
      }
    });
    return ids;
  }

  /**
   * 查询当前显示的实例（多实例组件专用）
   * @param {string} type 多实例组件类型，如 "ump-sdk-monitor-out-dialog"
   * @returns {Array} [{ index, target }, ...]
   */
  getInstances(type) {
    if (this.multiInstanceTypes.indexOf(type) === -1) {
      console.warn("[UIManager] getInstances: 未知的多实例组件类型:", type);
      return [];
    }
    const list = this.multiInstances[type] || [];
    return list.map((item) => ({ index: item.index, target: item.target }));
  }

  // ============ 实时刷新 DOM（内部使用） ============

  /**
   * 将样式应用到单实例组件的 DOM（实时刷新）
   * 由各组件提供 DOM 获取回调，避免 UIManager 直接依赖 SDK 内部属性
   */
  _applyStyleToSingleDom(id, styleConfig) {
    // 通过 SDK 提供的钩子获取组件 DOM
    const dom = this.sdk._getSingleDom ? this.sdk._getSingleDom(id) : null;
    if (!dom) return; // 组件未显示，无需刷新
    // 视频内嵌模式（传入容器 id）时，位置由容器决定，跳过位置应用（与创建时保持一致）
    const skipPosition =
      id === "ump-sdk-video-out-dialog" && !!(this.sdk.video && this.sdk.video.id);
    this._applyCssToDom(dom, id, styleConfig, { skipPosition });
  }

  /**
   * 将样式应用到多实例组件实例的 DOM（实时刷新）
   */
  _applyStyleToDom(type, instance, styleConfig) {
    if (!instance.dom) return;
    // 内嵌模式（如监控嵌入容器）下，实时刷新与重开创建保持一致：跳过位置，由容器决定
    const skipPosition = !!(instance && instance.skipPosition);
    this._applyCssToDom(instance.dom, `${type}[${instance.index}]`, styleConfig, {
      skipPosition,
    });
  }

  /**
   * 实际将样式配置应用到 DOM 元素
   * 根据配置项更新对应的 CSS 属性
   */
  _applyCssToDom(dom, id, styleConfig, options) {
    if (!dom || !styleConfig) return;
    const $dom = dom.jquery ? dom : $(dom);
    const parsed = this._parseId(id);
    const type = parsed.type;
    // 供内嵌模式（组件放在容器内，位置由容器决定）跳过位置应用，仅应用尺寸/属性等
    const skipPosition = !!(options && options.skipPosition);

    // 获取完整配置（用于位置计算，需要 position/offsetX/offsetY）
    const fullConfig = parsed.isMulti
      ? this._getMultiConfig(type, parsed.index)
      : this._getSingleConfig(type);
    const merged = this._mergeDeep(fullConfig, styleConfig);

    // 位置：position/offsetX/offsetY 改变时重新计算定位（内嵌模式跳过，位置由容器决定）
    if (
      !skipPosition &&
      (styleConfig.position !== undefined ||
        styleConfig.offsetX !== undefined ||
        styleConfig.offsetY !== undefined)
    ) {
      const posCss = this._calcPosition(
        merged.position,
        merged.offsetX,
        merged.offsetY
      );
      $dom.css(posCss);
    }

    // 尺寸
    // 群组卡片：宽度/高度仅在「展开」状态生效；收起状态只保留位置，不应用宽高（保持小圆钮尺寸）
    const isGroupCardCollapsed =
      type === "ump-sdk-group-card" &&
      $dom.attr("data-ui-collapsed") === "1";
    if (styleConfig.width !== undefined && !isGroupCardCollapsed) {
      $dom.css("width", styleConfig.width);
    }
    if (styleConfig.height !== undefined && !isGroupCardCollapsed) {
      $dom.css("height", styleConfig.height);
    }
    if (styleConfig.bgColor !== undefined) {
      $dom.css("background", styleConfig.bgColor);
    }
    if (styleConfig.borderColor !== undefined) {
      $dom.css("border-color", styleConfig.borderColor);
    }

    // 会议弹窗头部/底部相对弹窗主体的外凸偏移
    // headerTop → .ump-sdk-metting-headerInfo 的 margin-top
    // footerBottom → .ump-sdk-metting-footerActive 的 margin-bottom
    // 正值表示远离主体向外凸出，负值表示覆盖到主体上（默认 0 不外凸）
    if (type === "ump-sdk-metting-out-dialog") {
      if (styleConfig.headerTop !== undefined) {
        const v = styleConfig.headerTop;
        $dom.find(".ump-sdk-metting-headerInfo").css("margin-top", (typeof v === "number" ? v + "px" : v));
      }
      if (styleConfig.footerBottom !== undefined) {
        const v = styleConfig.footerBottom;
        $dom.find(".ump-sdk-metting-footerActive").css("margin-bottom", (typeof v === "number" ? v + "px" : v));
      }
      if (styleConfig.attendeePanelWidth !== undefined) {
        const v = styleConfig.attendeePanelWidth;
        $dom.find(".ump-sdk-metting-right").css("width", (typeof v === "number" ? v + "px" : v));
      }
    }

    // 各组件特有属性的实时刷新（字号/按钮尺寸等）
    // 监控弹窗只支持 tipFontSize（默认配置无 titleFontSize/closeSize），
    // 但 selector 中包含 .ump-sdk-monitor-out-dialog-tip，需把 monitor 类型一并加入判断条件
    if (type === "ump-sdk-voice-out-dialog" || type === "ump-sdk-video-out-dialog" || type === "ump-sdk-caller-card" || type === "ump-sdk-monitor-out-dialog") {
      // 通用数字校验：NaN / 非有限数跳过，避免渲染成 "NaNpx" / "undefinedpx"
      // 这类值通常来自表单读取 Number(undefined)=NaN 或用户直接传 NaN
      const isFiniteNum = (v) => typeof v === "number" && isFinite(v);
      if (styleConfig.tipFontSize !== undefined && isFiniteNum(styleConfig.tipFontSize)) {
        $dom.find(".ump-sdk-voice-out-dialog-tip, .ump-sdk-video-out-dialog-tip, .ump-sdk-monitor-out-dialog-tip").css("font-size", styleConfig.tipFontSize + "px");
      }
      if (styleConfig.titleFontSize !== undefined && isFiniteNum(styleConfig.titleFontSize)) {
        $dom.find(".ump-sdk-voice-out-dialog-title, .ump-sdk-video-out-dialog-title").css("font-size", styleConfig.titleFontSize + "px");
      }
      if (styleConfig.closeSize !== undefined && isFiniteNum(styleConfig.closeSize)) {
        $dom.find(".ump-sdk-voice-out-dialog-hang-up, .ump-sdk-video-out-dialog-hang-up").css({
          width: styleConfig.closeSize + "px",
          height: styleConfig.closeSize + "px",
        });
      }
    }
    // 自定义 HTML 属性（attrs）：应用到组件根 DOM（实时刷新）
    // 例：setStyle(id, { attrs: { "data-app": "123" } }) 会给组件根 DOM 加上 data-app="123"
    if (styleConfig.attrs && typeof styleConfig.attrs === "object") {
      $dom.attr(styleConfig.attrs);
    }
  }
}

(() => {
  class UMPSDK {
    constructor(config) {
      // PTZ 云台控制状态
      this.ptzPressTimers = {};   // { cid: intervalTimer }
      this.ptzInstances = {};     // { cid: { isPressed, zoomLevel } }
      this.loginStatusNotified = false; // 是否已提示登录结果
      this.isInitializing = false; // 是否正在初始化（防止重复点击）
      this.appId = config.appId || "";
      this.appSecret = config.appSecret || "";
      this.url = config.url || ""; // 用于跨域代理
      this.style = config.style || ""; // 来电卡片的style
      this.callback = config.callback; // 非必填
      this.logCallback = config.logCallback; // 非必填
      this.accessToken = "";
      this.mdcIP = config.mdcIP || "";
      this.isdn = config.isdn || "";
      this.isdnPwd = config.isdnPwd || "";
      this.disAccount = config.disAccount || "";
      this.mode = config.mode || "wssflow";
      // 卡片样式集合
      this.cardStyle = {
        voiceStyle: "",
        videoStyle: "",
        monitorStyle: "",
      };
      // 计时器集合，数组对象{cid: cid, timer: timer}
      this.timer = {
        voiceTimer: [],
        videoTimer: [],
        monitorTimer: [],
        isCalling: false,
      };
      // yuv的player实例集合
      this.player = {};
      // 订阅群组isdn集合，对象数组{cid: cid, groupId: groupId}
      this.subscribGroupIsdn = [];
      // 分发对象的集合对象
      // 结示例{cid-xxx: [{isdn: isdn, isGroup: isGroup}]}
      this.dispatchArr = {};
      this.voice = {
        style: "",
        id: "", // 内嵌模式容器 id
        instances: {}, // 语音通话实例集合（按 cid 索引）：{ cid: { dom, index, target } }
      }; // 点呼业务
      this.video = {}; // 视频呼叫
      this.windowShare = {}; // 共享桌面
      this.monitor = {}; // 视频监控
      this.idMap = [];
      this.group = {
        style: "",
      }; // 群组业务
      this.msg = {
        fileName: "",
        authorizationHeader: "",
        //
        msgid: "",
      }; // 短彩信业务
      this.metting = {
        // 会议业务
        Attendees: "", // 主动入会的会议成员信息list数组
        isJoin: false, // 主动结束和被动入会离开状态锚点
        audience: false, // 会议静音状态锚点
        unJoinMetting: [], // 呼叫失败人员集合
        userInfoList: [], // 查询用户设备能力
        layoutStatus: false, // 分屏弹窗状态锚点
        macStatus: false,
        layoutType: [
          {
            id: 0,
            icon: "ump-screen-layout-1",
            name: "1屏",
            nameEn: "Screen No. 1",
            type: "CP_1_1",
            number: 1,
            pic: 1,
          },
          {
            id: 1,
            icon: "ump-screen-layout-2",
            name: "2屏",
            nameEn: "Screen No. 2",
            type: "CP_2_1",
            number: 2,
            pic: 2,
          },
          {
            id: 2,
            icon: "ump-screen-layout-3",
            name: "3屏",
            nameEn: "Screen No. 3",
            type: "CP_3_4",
            number: 3,
            pic: 16,
          },
          {
            id: 3,
            icon: "ump-screen-layout-4",
            name: "4屏",
            nameEn: "Screen No. 4",
            type: "CP_4_1",
            number: 4,
            pic: 4,
          },
          {
            id: 4,
            icon: "ump-screen-layout-5",
            name: "5屏",
            nameEn: "Screen No. 5",
            type: "CP_5_1",
            number: 5,
            pic: 5,
          },
          {
            id: 5,
            icon: "ump-screen-layout-6",
            name: "6屏",
            nameEn: "Screen No. 6",
            type: "CP_6_1",
            number: 6,
            pic: 9,
          },
          {
            id: 6,
            icon: "ump-screen-layout-7-1",
            name: "7屏",
            nameEn: "Screen No. 7-1",
            type: "CP_7_1",
            number: 7,
            pic: 16,
          },
          {
            id: 7,
            icon: "ump-screen-layout-7-2",
            name: "7屏",
            nameEn: "Screen No. 7-2",
            type: "CP_7_2",
            number: 7,
            pic: 16,
          },
          {
            id: 8,
            icon: "ump-screen-layout-8",
            name: "8屏",
            nameEn: "Screen No. 8",
            type: "CP_8_1",
            number: 8,
            pic: 16,
          },
          {
            id: 9,
            icon: "ump-screen-layout-9",
            name: "9屏",
            nameEn: "Screen No. 9",
            type: "CP_9_1",
            number: 9,
            pic: 9,
          },
          {
            id: 10,
            icon: "ump-screen-layout-10-1",
            name: "10屏",
            nameEn: "Screen No. 10-1",
            type: "CP_10_1",
            number: 10,
            pic: 16,
          },
          {
            id: 11,
            icon: "ump-screen-layout-10-2",
            name: "10屏",
            nameEn: "Screen No. 10-2",
            type: "CP_10_5",
            number: 10,
            pic: 16,
          },
          {
            id: 12,
            icon: "ump-screen-layout-13",
            name: "13屏",
            nameEn: "Screen No. 13",
            type: "CP_13_5",
            number: 13,
            pic: 16,
          },
          {
            id: 13,
            icon: "ump-screen-layout-16",
            name: "16屏",
            nameEn: "Screen No. 16",
            type: "CP_16_1",
            number: 16,
            pic: 16,
          },
        ], // 分屏模式
        choseLayoutType: "CP_4_1", // 存储用户选择的画面多屏布局模式，默认四屏
        memberList: [], // 多画面广播成员列表,
        girdNum: [1, 2, 3, 4], // 会场布局网格数量,
        gridClassName: ["grid0", "grid1", "grid2", "grid3"], // 布局的网格类名集合,
        setGridPerson: [], // 页面渲染的选中布局的入会人员
        setPageGridPerson: [], // 存储点击保存的选中布局的入会人员
        style: "",
        cid: "", // 会议计时器cid
      }; // 会议业务
      this.gis = {}; // gis订阅
      this.subscribe = {}; // 订阅用户
      this.department = {}; // 部门
      this.icp = {}; // 返回上层实例对象
      this.getTokenIntervalTimer = null; // 获取token计时器
      this.getTokenTime = 0; // 获取token的时间
      this.isUMPUserOut = false; // 用户是否被踢出
      this.wedcSDK = "";
      this.Emergency = []; //紧急组呼
      this.isUMPUserOutTimer = null; // 用户是否被踢出计时器
      this.downloadUrl = "https://sdkserver.cloudicp.huawei.com:8010/";
      this.patchGroupMap = new Map();
      this.patchGroupCache = new Map();

      // 初始化 UIManager（组件化配置管理器），挂载到 this.ui，对外暴露 ump.ui.* API
      // 在 init() 之前初始化，保证 SDK 实例化后即可使用 ump.ui.setStyle 等接口
      this.ui = new UIManager(this);

      // 单实例组件 DOM 获取钩子：供 UIManager 实时刷新样式时定位 DOM
      // 各组件在创建 DOM 时会写入 this.video.Dom / this.callerCardDom 等
      this._getSingleDom = (id) => {
        switch (id) {
          case "ump-sdk-video-out-dialog":
            // 优先返回接通后的视频播放窗口（ump-sdk-video-box），其次返回呼出弹窗，
            // 保证接通后 setStyle 修改宽度/高度/位移/位置时能实时刷新到视频框
            return this.video && this.video.boxDom
              ? this.video.boxDom
              : this.video && this.video.Dom
              ? this.video.Dom
              : null;
          case "ump-sdk-caller-card":
            return this.callerCardDom || null;
          default:
            return null;
        }
      };

      Object.defineProperty(this, "dict", {
        get: () => {
          return translations[this.getLang()] || {};
        },
      });
      this.init();
    }
    // 解析当前语言：兼容 i18n-handler 的 currentLang 与宿主页注入的 window.currentLang。
    // 界面文案（getLang / dict）与日志文案（translateLogText）共用这一处校验，未登记的语言按中文处理
    static resolveLang() {
      const lang = (typeof currentLang !== "undefined" && currentLang) || "zh";
      return translations[lang] ? lang : "zh";
    }
    getLang() {
      return UMPSDK.resolveLang();
    }
    async init() {
      const versionLabel = this.dict["Version"] || "";
      document.getElementById("ump-demo-version").innerHTML =
        `<span data-i18n="Version">${versionLabel}</span>${sdkVersion}`;

      // 防止重复初始化
      if (this.isInitializing) return;
      this.isInitializing = true;

      // 重置登录提示状态（允许重试）
      this.loginStatusNotified = false;

      if (!this.logCallback) {
        this.logCallback = (info) => console.log(info);
      }

      if (this.mode === "explore_more") {
        await this.loadMspPlayer();
      }

      this.initEnum();
      this.initICPSDK();

      ["phoneHistory", "meetingHistory"].forEach((key) => {
        const data = JSON.parse(localStorage.getItem(key)) || [];
        localStorage.setItem(key, JSON.stringify(data));
      });
    }
    // 动态加载免插件模式所需的播放器
    async loadMspPlayer() {
      if (window.MspPlayer && window.VideoCapture) {
        return; // 已加载
      }

      try {
        const module = await import("../msp-plugin.js");
        window.MspPlayer = module.MspPlayer;
        window.VideoCapture = module.VideoCapture;

        console.log("✅ 免插件播放器 MspPlayer 已加载");
      } catch (err) {
        console.error(
          "❌ 加载 msp-plugin.js 失败，请检查路径或浏览器兼容性",
          err
        );
        throw err;
      }
    }
    // 初始化icpsdk
    initICPSDK() {
      window.onfocus = () => {
        clearTimeout(this.isUMPUserOutTimer);
        this.isUMPUserOutTimer = setTimeout(() => {
          console.log("页面聚焦", this.isUMPUserOut, this);
          if (this.isUMPUserOut) {
            this.isUMPUserOut = false;
            this.initICPSDK();
          }
        }, 500);
      };
      let config = {
        serverWSPort: "8002",
        serverAddress: "sdkserver.cloudicp.huawei.com",
        serverHttpPort: "8002",
        debugMode: "false",
        mode: this.mode,
        mediaType: "2",
        ringFlag: "0",
        ssl_enable: true,
        videoConfLocalWindow: false,
      };
      config["sdkStatusNotify"] = (data) => {
        if (data.status === "0") {
          this.initSDKEvent();
          this.modifyMdcIp();
          this.logCallback?.(UMPSDK.logInfoFormat("🚀 SDK初始化成功"));
          console.log(this.pendingLoginData, "sym");
          if (this.pendingLoginData && !this.loginStatusNotified) {
            this.loginUdc(
              this.pendingLoginData.isdn,
              this.pendingLoginData.isdnPwd
            );
          }
          return;
        } else if (this.mode !== "explore_more") {
          this.logCallback?.(
            UMPSDK.logInfoFormat("❗初始化icpsdk异常：" + JSON.stringify(data))
          );
        }
      };

      // 创建 ICPSDK 实例
      this.wedcSDK =
        typeof ICPSDK === "function" ? new ICPSDK(config) : window.ICPSDK;
      window.ICPSDK = this.wedcSDK;
    }
    getDecodeTypeByArch() {
      const ua = navigator.userAgent.toLowerCase();
      const platform = navigator.platform.toLowerCase();

      // 判断是否为 ARM 架构（包含 aarch64/arm64）
      const isARM =
        ua.includes("aarch64") ||
        ua.includes("arm64") ||
        platform.includes("aarch64") ||
        ua.includes("arm") ||
        platform.includes("arm");

      return isARM ? 1 : 0; // 1:软解码（ARM），0:硬解码（x86/x64）
    }
    // 修改mdcip
    modifyMdcIp() {
      cloudICP.dispatch.webSocket.getLocalIp({
        callback: (data) => {
          let currentIp = data.mdcip;
          console.log(
            this.wedcSDK.config.mspVersion,
            data.mspVersion,
            "*****************"
          );
          if (this.wedcSDK.config.mspVersion == data.mspVersion) {
            this.removeMsgDom();
          } else {
            // 1:（ARM），0:（x86/x64）
            var iSystemType = this.getDecodeTypeByArch();
            var strUrl;
            if (iSystemType == 1) {
              strUrl =
                "https://" +
                cloudICP.config.serverDomain +
                ":8010/" +
                cloudICP.config.mspVersion +
                "/msp_" +
                cloudICP.config.mspVersion +
                "_arm64.deb";
            } else {
              strUrl =
                "https://" +
                cloudICP.config.serverDomain +
                ":8010/" +
                cloudICP.config.mspVersion +
                "/msp_" +
                cloudICP.config.mspVersion +
                "_x64.zip";
            }

            this.downloadUrl = strUrl;
            this.showMessage("LoginTxet", "error", "showHrefID", "targetID");
            console.log("插件版本打印11111111111");
          }
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "当前地址：" + currentIp + "服务器地址：" + this.mdcIP
              )
            );
          }
          if (this.mdcIP && this.mdcIP !== currentIp) {
            cloudICP.dispatch.webSocket.ModifyMdcIp({
              mdcip: this.mdcIP,
              callback: (data) => {
                if (data.mdc_result === 0) {
                  if (this.logCallback) {
                    this.logCallback(
                      UMPSDK.logInfoFormat("🚀修改mdcip成功，初始化成功！")
                    );
                  }
                } else {
                  // if (this.callback) {
                  //   this.callback('❗修改mdcip失败')
                  // }
                  this.showMessage(
                    "Failed_to_modify_mdcip",
                    "error",
                    "showHrefID"
                  );
                  if (this.logCallback) {
                    this.logCallback(
                      UMPSDK.logInfoFormat("❗修改mdcip失败，初始化失败！")
                    );
                  }
                }
              },
            });
          } else {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("🚀mdcip无需修改，初始化成功！")
              );
            }
          }
          // 根据传入disAccount指定参数，判断是否调用迪艾斯查询账户密码接口
          if (this.disAccount && this.disAccount.length > 0) {
            fetch("/oauth/v2/getUserInfoByDs", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json, text/plain, */*",
              },
              body: JSON.stringify({
                dsAccount: this.disAccount,
              }),
            })
              .then((response) => response.json())
              .then((data) => {
                if (data.data) {
                  this.showMessage("Exit_UDC_successful", "success");
                  console.log("迪艾斯账号密码查询成功:", data);
                  this.isdn = data.data.isdn;
                  this.isdnPwd = data.data.password;
                  this.loginUdc();
                }
              })
              .catch((error) => {
                console.error("迪艾斯账号密码查询失败:", error);
                this.showMessage("Exit_UDC_failed", "error");
              });
          } else {
            this.loginUdc();
          }
        },
      });
    }
    // 登录udc
    loginUdc(isdn, isdnPwd) {
      if (this.loginStatusNotified) return;

      const user = isdn || this.isdn;
      const password = isdnPwd || this.isdnPwd;

      this.loginStatusNotified = true;

      cloudICP.dispatch.auth.unifiedLogin({
        user,
        password,
        force: "true",
        callback: (rsp) => {
          console.log("unifiedLogin 响应:", rsp);

          if (rsp.rsp === "0") {
            console.log("0000000000000000000000000000");
            this.showMessage?.("Initialization_successful", "success");

            this.initVoiceHandler();
            this.initVideoHandler();
            this.initWindowShare();
            this.initMonitorHandler();
            this.initGroupHandler();
            this.initMessageHandler();
            this.initMetingHandler();
            this.initGis();
            this.initSubscribeUserStatus();
            this.initQueryGroup();
            this.initDepartment();
            this.initIcp();

            this.logCallback?.(
              UMPSDK.logInfoFormat("🚀 登录成功: " + JSON.stringify(rsp))
            );
            this.queryingTheConferenceStatus();
          } else {
            this.showMessage?.("Initialization_failed", "error");
            this.logCallback?.(
              UMPSDK.logInfoFormat("❗ 登录失败: " + JSON.stringify(rsp))
            );
          }

          if (this.callback) {
            this.callback(rsp);
          }

          this.isInitializing = false;
        },
      });
    }
    //登出
    logout() {
      cloudICP.dispatch.auth.unifiedLogout({
        callback: (data) => {
          if (data.rsp == 0) {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("🚀退出udc成功" + JSON.stringify(data))
              );
              this.showMessage("Exit_UDC_successful", "success");
              location.reload();
            }
          } else {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("🚀退出登录udc失败" + JSON.stringify(data))
              );
              this.showMessage("Exit_UDC_failed", "error");
            }
          }
        },
      });
    }
    // ==================================工具函数==================================
    /**
     * 执行注册事件
     * @param {Object} obj {eventType: string, eventName: string, callback: function}
     */
    static sdkRegister(obj) {
      const findIndex = UMPSDK.eventList.findIndex(
        (ite) =>
          ite.eventType === obj.eventType && ite.eventName === obj.eventName
      );
      if (findIndex !== -1) {
        UMPSDK.eventList.splice(findIndex, 1, obj);
      } else {
        UMPSDK.eventList.push(obj);
      }
    }
    sdkRegisterHandler(eventType, eventName, data) {
      const findItem = UMPSDK.eventList.find(
        (ite) => ite.eventType === eventType && ite.eventName === eventName
      );
      if (findItem && typeof findItem.callback === "function") {
        findItem.callback(data);
      }
    }

    // 处理时间格式 00:00:00
    static timeHandler(time) {
      if (time || time === 0) {
        const hours = Math.floor(time / (60 * 60));
        const minutes = Math.floor((time % (60 * 60)) / 60);
        const remainingSeconds = time % 60;
        return (
          (hours < 10 ? "0" + hours : hours) +
          ":" +
          (minutes < 10 ? "0" + minutes : minutes) +
          ":" +
          (remainingSeconds < 10 ? "0" + remainingSeconds : remainingSeconds)
        );
      } else {
        return "";
      }
    }
    // 格式化时间 YYYY=年2019 YY=年19 MM=月 DD=天 hh:时 mm:分 ss:秒
    static dateFormat(type, val) {
      const date = val
        ? new Date(/^[0-9]*$/g.test(val) ? Number(val) : val)
        : new Date();
      const YYYY = String(date.getFullYear());
      const YY = String(date.getFullYear()).substring(2);
      const m = date.getMonth() + 1;
      const MM = m > 9 ? String(m) : "0" + m;
      const d = date.getDate();
      const DD = d > 9 ? String(d) : "0" + d;
      const h = date.getHours();
      const hh = h > 9 ? String(h) : "0" + h;
      const $m = date.getMinutes();
      const mm = $m > 9 ? String($m) : "0" + $m;
      const s = date.getSeconds();
      const ss = s > 9 ? String(s) : "0" + s;
      const obj = { YYYY, YY, MM, DD, hh, mm, ss };
      return type.replace(
        /(YYYY)|(MM)|(DD)|(hh)|(mm)|(ss)/g,
        (key) => obj[key]
      );
    }
    // 格式化日志信息。日志文案按当前语言显示，中文片段的英文对照见 lang.js 的 logTextMap
    static logInfoFormat(text) {
      return UMPSDK.translateLogText(
        `[${UMPSDK.dateFormat("YYYY-MM-DD hh:mm:ss")}]：${text}`
      );
    }
    // 按当前语言处理日志文案（对照表见 lang.js 的 logTextMap，未登记的原样保留）：
    // 先把每段连续的汉字替换为登记的文案，再把中文标点替换为对应的英文标点
    static translateLogText(text) {
      const lang = UMPSDK.resolveLang();
      const map =
        (typeof logTextMap !== "undefined" && logTextMap[lang]) || {};
      // 各调用点的日志都是"中文描述 + JSON 载荷"，载荷从第一个 { 开始。
      // 只翻译 { 之前的描述，载荷里的内容（用户名、服务器返回的消息等）保持原样
      const line = String(text);
      const payloadStart = line.indexOf("{");
      const head = payloadStart === -1 ? line : line.slice(0, payloadStart);
      const tail = payloadStart === -1 ? "" : line.slice(payloadStart);
      const translated = head
        .replace(
          /(^|[^\u4e00-\u9fa5])([\u4e00-\u9fa5]+)/g,
          (m, prev, words) => {
            const hit = map[words];
            if (hit === undefined) return m;
            // 汉字片段前面紧挨着英文或数字时补一个空格，避免英文粘在一起
            const gap =
              /[A-Za-z0-9]/.test(prev) && !hit.startsWith(" ") ? " " : "";
            return prev + gap + hit;
          }
        )
        .replace(/[\u3000-\u303f\uff00-\uffef]/g, (ch) => map[ch] || ch);
      // 没有对照表（中文模式）时原样返回，输出与改造前完全一致
      if (!Object.keys(map).length) return translated + tail;
      if (!tail) return translated;
      // 英文描述与载荷之间统一保留一个空格
      const description = translated.replace(/\s+$/, "");
      return description + (description ? " " : "") + tail;
    }

    /**
     * 计算缩放后的尺寸
     * @param {string} containerId - 父容器 DOM 的 ID
     * @param {Object} baseMap - 要计算的键值对，例如 { tipFontSize: 14, titleFontSize: 16, closeSize: 36 }
     * @param {number} baseWidth - 以多少宽度为基准（默认 200）
     * @returns {Object} - 返回按比例计算后的值，例如 { tipFontSize: 12.3, titleFontSize: 14, closeSize: 32 }
     */
    static getScaledSizes(containerId, baseMap = {}, baseWidth = 200) {
      const result = {};
      const container = document.getElementById(containerId);

      if (!container) {
        // 容器找不到，直接返回最大值
        Object.entries(baseMap).forEach(([key, val]) => {
          result[key] = val;
        });
        return result;
      }

      const width = container.offsetWidth;
      const scale = width >= baseWidth ? 1 : width / baseWidth;

      Object.entries(baseMap).forEach(([key, val]) => {
        // val 为 undefined / null / NaN / 非数字时直接原样返回，
        // 避免 NaN * scale = NaN 渲染成 "font-size: NaNpx" 被浏览器解析为 0
        if (typeof val !== "number" || !isFinite(val)) {
          result[key] = val;
          return;
        }
        result[key] = val * scale;
      });

      return result;
    }

    //查询用户信息
    getUserInfo() {
      let param = {
        limit: "5000",
        callback: (data) => {
          if (data.rsp === "0") {
            this.metting.userInfoList = [...data.list];
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询用户信息" + JSON.stringify(data))
              );
            }
          } else {
            this.logCallback(
              UMPSDK.logInfoFormat("查询用户信息" + JSON.stringify(data))
            );
          }
        },
      };
      cloudICP.dispatch.query.queryUserListV1(param);
    }
    // ==================================工具函数==================================
    // ===================================枚举=====================================
    initEnum() {
      const zh = {
        "OnDialOutProceeding-2005": "连接中",
        "OnDialOutProceeding-3004": "连接中",
        "OnDialOutRinging-2006": "振铃中",
        "OnDialOutRinging-3005": "振铃中",
        "OnConfDialInRinging-2002": "音频会议",
        "OnCallConnect-2003": "通话中",
        "OnCallConnect-2007": "通话中",
        "OnDialOutFailure-2013": "被叫忙",
        "OnDialOutFailure-2016": "没有权限外呼",
        "OnDialOutFailure-2017": "被叫没有应答，超时",
        "OnDialOutFailure-2018": "被叫号码不存在",
        "OnDialOutFailure-2024": "被叫号码未在线或被叫号码挂断呼叫",
        "OnDialOutFailure-2049": "对端不支持该操作",
        "OnDialOutFailure-2052": "被叫号码没有呼入权限",
        "OnDialOutFailure-2023": "对端不支持所需的音频格式",
        "OnDialOutFailure-2033": "远程断电",
        "OnDialOutFailure-2048": "本端不支持该操作",
        "OnDialOutFailure-3013": "对端忙",
        "OnDialOutFailure-3014": "没有视频点呼权限",
        "OnDialOutFailure-3015": "对端超时",
        "OnDialOutFailure-3016": "对端号码不存在",
        "OnDialOutFailure-3021": "对端未在线或被对端挂断呼叫",
        "OnDialOutFailure-3044": "本端不支持该操作",
        "OnDialOutFailure-3045":
          "对端不支持该操作，可能是没有权限，或者是不支持该分辨率",
        "OnDialOutFailure-3048": "对端没有权限",
        "OnDialInRinging-2002": "语音呼叫",
        "OnDialInRinging-3002": "视频呼叫",
        "OnConfDialInRinging-3002": "视频会议",
        "OnDialInRinging-3011": "视频分发",
        "OnSendDispSMSResult-1": "业务不支持，如对方不支持加密短信或无权限等",
        "OnSendDispSMSResult-2": "VPN权限非法",
        "OnSendDispSMSResult-3": "对方号码不存在",
        "OnSendDispSMSResult-5": "号码被锁定",
        "OnSendDispMMSResult-1": "业务不支持，如对方不支持加密短信或无权限等",
        "OnSendDispMMSResult-2": "VPN权限非法",
        "OnSendDispMMSResult-3": "对方号码不存在",
        "OnSendDispMMSResult-5": "号码被锁定",
        "OnSendDispMMSResult-6": "无效msgid",
        "OnVideoDispatchFailure-40097": "服务器端返回错误, 操作被调度机拒绝",
        "OnVideoDispatchFailure-40106": "已经存在，重复分发",
        "OnVideoDispatchFailure-40107": "该用户不存在",
        "OnVideoDispatchFailure-40108": "该用户没有注册",
        "OnVideoDispatchFailure-40109": "定时器调度失败",
        "OnVideoDispatchFailure-40110": "调度机转接失败",
        "OnVideoDispatchFailure-40117": "版本不匹配",
        "OnVideoDispatchFailure-40121": "目标正在通话中，拒绝调度台抢话",
        "OnVideoDispatchFailure-40122": "该视频源转发的数量已经超过系统限制",
        "OnVideoDispatchFailure-40124": "版本不支持",
        "OnVideoDispatchFailure-40126": "号码错误",
        "OnVideoDispatchFailure-40134": "本地IP地址无效",
        "OnVideoDispatchFailure-40151": "视频分发或转接失败：vpn不支持",
        "OnVideoDispatchFailure-40154": "转码繁忙，请尝试不转码发送",
        "OnVideoDispatchFailure-40155": "调度机取消转接未允许",
        "OnVideoDispatchFailure-40156": "调度机已完成取消转接",
        "OnVideoDispatchFailure-40157": "调度机取消转接失败",
        "OnVideoDispatchFailure-40158": "无权限",
        "OnVideoDispatchFailure-40159": "用户不支持",
        "OnVideoDispatchFailure-40164": "会话存在",
        "OnVideoDispatchFailure-40166": "操作不被接受，因为正在请求保持呼叫中",
        "OnVideoDispatchStatusNotify-4021": "连接",
        "OnVideoDispatchStatusNotify-4022": "呼叫",
        "OnVideoDispatchStatusNotify-4023": "抢话",
      };
      const en = {
        "OnDialOutProceeding-2005": "Connecting",
        "OnDialOutProceeding-3004": "Connecting",
        "OnDialOutRinging-2006": "Ringing",
        "OnDialOutRinging-3005": "Ringing",
        "OnConfDialInRinging-2002": "Audio Conference",
        "OnCallConnect-2003": "In Call",
        "OnCallConnect-2007": "In Call",
        "OnDialOutFailure-2013": "Callee Busy",
        "OnDialOutFailure-2016": "No Permission to Call Out",
        "OnDialOutFailure-2017": "No Answer, Timeout",
        "OnDialOutFailure-2018": "Callee Number Does Not Exist",
        "OnDialOutFailure-2024": "Callee Offline or Rejected Call",
        "OnDialOutFailure-2049": "Peer Operation Not Supported",
        "OnDialOutFailure-2052": "Callee Lacks Incoming Call Permission",
        "OnDialOutFailure-2023": "Audio Format Not Supported by Peer",
        "OnDialOutFailure-2033": "Remote Power Off",
        "OnDialOutFailure-2048": "Local Operation Not Supported",
        "OnDialOutFailure-3013": "Peer Busy",
        "OnDialOutFailure-3014": "No Video Call Permission",
        "OnDialOutFailure-3015": "Peer Timeout",
        "OnDialOutFailure-3016": "Peer Number Does Not Exist",
        "OnDialOutFailure-3021": "Peer Offline or Rejected Call",
        "OnDialOutFailure-3044": "Local Operation Not Supported",
        "OnDialOutFailure-3045":
          "Operation Not Supported or No Permission, or Resolution Not Supported",
        "OnDialOutFailure-3048": "Peer Has No Permission",
        "OnDialInRinging-2002": "Voice Call",
        "OnDialInRinging-3002": "Video Call",
        "OnConfDialInRinging-3002": "Video Conference",
        "OnDialInRinging-3011": "Video Distribution",
        "OnSendDispSMSResult-1":
          "Unsupported Service, e.g., Peer Does Not Support Encrypted SMS or No Permission",
        "OnSendDispSMSResult-2": "Invalid VPN Permission",
        "OnSendDispSMSResult-3": "Recipient Number Does Not Exist",
        "OnSendDispSMSResult-5": "Number Locked",
        "OnSendDispMMSResult-1":
          "Unsupported Service, e.g., Peer Does Not Support Encrypted MMS or No Permission",
        "OnSendDispMMSResult-2": "Invalid VPN Permission",
        "OnSendDispMMSResult-3": "Recipient Number Does Not Exist",
        "OnSendDispMMSResult-5": "Number Locked",
        "OnSendDispMMSResult-6": "Invalid msgid",
        "OnVideoDispatchFailure-40097":
          "Server Error, Operation Rejected by Dispatcher",
        "OnVideoDispatchFailure-40106": "Already Exists, Duplicate Dispatch",
        "OnVideoDispatchFailure-40107": "User Does Not Exist",
        "OnVideoDispatchFailure-40108": "User Not Registered",
        "OnVideoDispatchFailure-40109": "Timer Dispatch Failed",
        "OnVideoDispatchFailure-40110": "Dispatcher Transfer Failed",
        "OnVideoDispatchFailure-40117": "Version Mismatch",
        "OnVideoDispatchFailure-40121":
          "Target Is in Call, Rejecting Dispatch Interruption",
        "OnVideoDispatchFailure-40122": "Forwarding Limit Exceeded",
        "OnVideoDispatchFailure-40124": "Unsupported Version",
        "OnVideoDispatchFailure-40126": "Invalid Number",
        "OnVideoDispatchFailure-40134": "Invalid Local IP Address",
        "OnVideoDispatchFailure-40151":
          "Dispatch or Transfer Failed: VPN Not Supported",
        "OnVideoDispatchFailure-40154":
          "Transcoding Busy, Try Sending Without Transcoding",
        "OnVideoDispatchFailure-40155":
          "Dispatcher Cancel Transfer Not Allowed",
        "OnVideoDispatchFailure-40156": "Dispatcher Transfer Cancelled",
        "OnVideoDispatchFailure-40157": "Dispatcher Cancel Transfer Failed",
        "OnVideoDispatchFailure-40158": "No Permission",
        "OnVideoDispatchFailure-40159": "User Not Supported",
        "OnVideoDispatchFailure-40164": "Session Exists",
        "OnVideoDispatchFailure-40166":
          "Operation Denied: Call on Hold Request in Progress",
        "OnVideoDispatchStatusNotify-4021": "connection",
        "OnVideoDispatchStatusNotify-4022": "calling",
        "OnVideoDispatchStatusNotify-4023": "holdup",
      };
      this.CommunicateStatusEnumCn = zh;
      this.CommunicateStatusEnumEn = en;
      const getCurrentLang = () => this.getLang();

      this.CommunicateStatusEnum = new Proxy(
        {},
        {
          get: (_, key) => {
            const lang = getCurrentLang();
            if (lang === "en") {
              return this.CommunicateStatusEnumEn[key] || key;
            }
            return this.CommunicateStatusEnumCn[key] || key;
          },
        }
      );
    }
    // ===================================枚举=====================================
    // ==================================公共组件==================================
    /**
     * 消息提示
     * @param key 提示内容的i18n key
     * @param type message的类型，可选success、warning、error
     * @param des 请求返回的message语句
     */
    showMessage(key, type = "success", showHrefID, targetID, des = "") {
      let text = this.dict[key] || key;
      if (des) {
        text += des;
      }
      const tipDomNum = $(".ump-sdk-message").length || 0;
      const targetDom = $(`#ump-sdk-message-${targetID}`);
      if (targetDom.length && targetID) return;

      // 多实例组件：注册到 UIManager 并获取合并后的配置
      // 配置优先级：默认值 > setStyle 预设/覆盖（showMessage 无业务 style 参数）
      const msgIndex = this.ui._registerInstance("ump-sdk-message", targetID || key, null);
      const msgConfig = this.ui._getMultiConfig("ump-sdk-message", msgIndex);

      // 从配置读取：首条距顶部距离、多条间距、显示时长
      const firstTop = msgConfig.firstTop;
      const offsetTop = msgConfig.offsetTop;
      const duration = msgConfig.duration;

      const tipDom =
        $(`<div class="ump-sdk ump-sdk-message" id="ump-sdk-message-${targetID}" data-ui-index="${msgIndex}" data-ui-id="ump-sdk-message[${msgIndex}]" style="top: ${
          (tipDomNum + 1) * offsetTop
        }px">
      <div class="ump-sdk-message-text-warpper">
      <div class="ump-sdk-message-img-${type}"></div>
      <div>${text}</div>
      </div>
      <div data-i18n="MSP_download_ink" id="ump-sdk-message-${showHrefID}" class="ump-sdk-message-erds">${this.dict["MSP_download_ink"]}<a data-i18n="ClickHere" target="_blank" href=${
          this.downloadUrl
        }>${this.dict["ClickHere"]}</a></div>
      </div>`);
      // 更新 UIManager 中实例的 DOM 引用
      const msgInstance = this.ui._findInstance("ump-sdk-message", msgIndex);
      if (msgInstance) {
        msgInstance.dom = tipDom;
      }
      // $("body").append(tipDom);
      appendWithI18n(tipDom);
      if (showHrefID && targetID) return;
      setTimeout(() => {
        // 从 UIManager 注销该消息实例（索引立即释放，下次创建可复用）
        this.ui._unregisterInstance("ump-sdk-message", msgIndex);
        tipDom.remove();
        const tipDomArr = Array.from(
          document.getElementsByClassName("ump-sdk-message")
        );
        tipDomArr.forEach((ite, idx) => {
          ite.style.top = `${(idx + 1) * offsetTop}px`;
        });
      }, duration);
    }
    removeMsgDom() {
      setTimeout(() => {
        const targetDom = document.getElementById("ump-sdk-message-targetID");
        if (targetDom) {
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat("🚗🚗🚗执行移除-检测版本匹配弹窗")
            );
          }
          console.log(
            targetDom,
            "=============检测版本匹配弹窗移除是否执行=========(获取节点成功)"
          );
          targetDom.remove();
        } else {
          console.log(
            targetDom,
            "=============检测版本匹配弹窗移除是否执行=========(获取节点失败)"
          );
        }
      }, 400);
    }
    createYuvPlayer(data, el) {
      if (this.mode !== "wssflow") return;
      const wsUrl = data["value"]["wssUrl"];
      var msp_player = null;
      var iWidth = el.clientWidth;
      var iHeight = el.clientHeight;
      if (iWidth < 800 ) {
        iWidth = 800; 
        iHeight = 450;
      }
      const playerConfig = {
        wsUrl,
        el, //播放器挂载的 DOM
        sharpType: {
          width: iWidth,
          height: iHeight,
        },
        cid: data["value"]["cid"],
      };
      try {
        msp_player = new MSP_PLAYER(playerConfig);
      } catch (error) {
        console.log("msp_player", msp_player);
      }
      return msp_player;
    }
    // 统一释放指定通话的WebGL播放器：异常不中断调用方后续流程
    releasePlayerByCid(cid) {
      if (!cid) return;
      const playerKey = `player${cid}`;
      if (!this.player[playerKey]) return;
      let stopError = null;
      try {
        this.player[playerKey].stop();
      } catch (error) {
        stopError = error;
      }
      this.player[playerKey] = null;
      delete this.player[playerKey];
      if (stopError) {
        try {
          const logText = UMPSDK.logInfoFormat(
            `releasePlayerByCid failed, cid=${cid}: ${stopError}`
          );
          if (this.logCallback) {
            this.logCallback(logText);
          } else {
            console.log(logText);
          }
        } catch (logError) {
          console.log("releasePlayerByCid log failed:", logError);
        }
      }
    }
    // 拖动函数
    draggable(elementId) {
      const draggableElement = document.getElementById(elementId);
      let isDragging = false;
      let startX = 0;
      let startY = 0;
      console.log(elementId,draggableElement,'draggableElement')
      if (!draggableElement)
      draggableElement.addEventListener("mousedown", function (event) {
        if (isDraggingEnabled()) {
          isDragging = true;
          startX = event.clientX - draggableElement.offsetLeft;
          startY = event.clientY - draggableElement.offsetTop;
        }
      });
      document.addEventListener("mousemove", function (event) {
        if (isDragging) {
          var newX = event.clientX - startX;
          var newY = event.clientY - startY;
          draggableElement.style.left = newX + "px";
          draggableElement.style.top = newY + "px";
        }
      });
      document.addEventListener("mouseup", function () {
        isDragging = false;
      });
      function isDraggingEnabled() {
        // 添加你的条件判断逻辑来决定是否允许拖动
        // 返回 true 表示允许拖动，返回 false 表示禁用拖动
        return true;
      }
      return {
        disableDragging: function () {
          isDraggingEnabled = function () {
            return false;
          };
          draggableElement.style = ""; // 移除内联样式
        },
        enableDragging: function () {
          isDraggingEnabled = function () {
            return true;
          };
        },
      };
    }
    // ==================================公共组件==================================
    // 清除timer
    clearTimerHandler(type, cid) {
      const findItem = this.timer[type].find((ite) => ite.cid === cid);
      if (findItem) {
        clearInterval(findItem.timer);
      }
    }
    // 注册事件
    initSDKEvent() {
      console.log("注册事件", "sym");
      let that = this;
      // ===========================MSPNotify媒体状态事件==================================
      // 开始共享桌面结果通知
      cloudICP.dispatch.event.register({
        eventType: "MSPNotify",
        eventName: "OnStartWindowShare",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MSPNotify", "OnStartWindowShare", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "开始共享桌面结果通知OnStartWindowShare" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.showMessage("Start_sharing_desktop_successfully", "successs");
          } else if (data.rsp === "1") {
            this.showMessage("No_local_camera_detected", "error");
          } else if (data.rsp === "3") {
            this.showMessage("Session_cid_does_not_exist", "error");
          } else if (data.rsp === "4") {
            this.showMessage("Window_is_not_visible", "error");
          } else if (data.rsp === "6") {
            this.showMessage("Specified_shared_window_name_not_found", "error");
          }
        },
      });

      // 查询视频信息结果通知
      cloudICP.dispatch.event.register({
        eventType: "MSPNotify",
        eventName: "OnQueryVideoInfoResult",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MSPNotify", "OnQueryVideoInfoResult", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "查询视频信息结果通知OnQueryVideoInfoResult" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });

      // 停止共享桌面结果通知（620版本未提供）
      // cloudICP.dispatch.event.register({
      //   eventType: 'MSPNotify',
      //   eventName: 'OnStopWindowShare',
      //   callback: (data)=>{
      //     // UMPSDK触发注册事件
      //     this.sdkRegisterHandler('VoiceNotify', 'OnUserStatusNotify', data)
      //     if (this.logCallback) {
      //       this.logCallback(
      //           UMPSDK.logInfoFormat('停止共享桌面结果通知OnStopWindowShare' + JSON.stringify(data))
      //       )
      //     }
      //   }
      // })
      // ===========================VoiceNotify语音状态事件==================================
      // 用户状态通知
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnUserStatusNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnUserStatusNotify", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "用户状态通知OnUserStatusNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 注册外呼呼出事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnDialOutProceeding",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnDialOutProceeding", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "呼出事件OnDialOutProceeding" + JSON.stringify(data)
              )
            );
          }
          // 语音点呼外呼
          if (data.rsp === "2005" && (data.value.calltype === "voice" || data.value.calltype === "halfdial")) {
            this.openVoiceDialog(data, this.cardStyle.voiceStyle);
            // 向本地添加呼出记录
            let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
            data.value.startTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm:ss");
            data.value.status = true;
            data.value.callState = 0; // 呼出
            phoneHistory.push(data.value);
            localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          }
          // 视频点呼外呼
          if (data.rsp === "3004" && data.value.calltype === "video") {
            this.openVideoDialog(data, this.cardStyle.videoStyle);
          }
          // 监控发起
          if (data.rsp === "3004" && data.value.calltype === "monitor") {
            this.openMonitorDialog(data, this.cardStyle.monitorStyle);
          }
        },
      });
      // 注册呼出失败事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnDialOutFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnDialOutFailure", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "呼出失败事件OnDialOutFailure" + JSON.stringify(data)
              )
            );
          }
          // 语音呼出失败
          if (data.value.calltype === "voice") {
            this.openVoiceDialog(data);
            setTimeout(() => {
              // 呼出失败：统一注销实例（含 UIManager 索引回收），与 OnCallRelease 逻辑一致
              if (this.voice.instances[data.value.cid]) {
                this._closeVoiceInstance(data.value.cid);
              } else {
                this.clearTimerHandler("voiceTimer", data.value.cid);
                const voiceDom = $(`#ump-sdk-voice-out-dialog-${data.value.cid}`);
                voiceDom && voiceDom.remove();
                this.timer.isCalling =
                  Object.keys(this.voice.instances).length > 0;
              }
            }, 10000);
            // 呼出失败，修改通话记录状态，并记录结束时间
            let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
            phoneHistory.map((item) => {
              if (item.cid === data.value.cid) {
                item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                item.status = false;
              }
            });
            localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          }
          // 视频呼出失败
          if (data.value.calltype === "video") {
            this.openVideoDialog(data);
            setTimeout(() => {
              const videoDom = $(`#ump-sdk-video-out-dialog-${data.value.cid}`);
              this.timer.isCalling = false;
              videoDom && videoDom.remove();
            }, 10000);
          }
          // 监控呼出失败
          if (data.value.calltype === "monitor") {
            this.openMonitorDialog(data);
          }
        },
      });
      // 注册呼出回铃事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnDialOutRinging",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnDialOutRinging", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "呼出振铃事件OnDialOutRinging" + JSON.stringify(data)
              )
            );
          }
          // 语音点呼呼出振铃
          if (data.rsp === "2006" && data.value.calltype === "voice") {
            this.openVoiceDialog(data, this.voice.style);
          }
          // 视频点呼呼出振铃
          if (data.rsp === "3005" && data.value.calltype === "video") {
            this.openVideoDialog(data, this.voice.style);
          }
          // 监控呼出振铃
          if (data.rsp === "3005" && data.value.calltype === "monitor") {
            this.openMonitorDialog(data);
          }
        },
      });
      // 注册呼入振铃事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnDialInRinging",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnDialInRinging", data);
          // 向本地添加呼入记录
          let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
          data.value.startTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
          data.value.status = true;
          data.value.callState = 1; // 呼入
          phoneHistory.push(data.value);
          localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "呼入振铃事件OnDialInRinging" + JSON.stringify(data)
              )
            );
          }
          if (this.timer.isCalling) {
            const { cid, calltype } = data.value;
            switch (calltype) {
              case "voice":
                cloudICP.dispatch.voice.reject({
                  cid,
                  callback: (rsp) => {
                    if (this.logCallback) {
                      this.logCallback(
                        UMPSDK.logInfoFormat(
                          "拒接语音点呼" + JSON.stringify(rsp)
                        )
                      );
                      // 向本地添加拒听呼入记录
                      let phoneHistory = JSON.parse(
                        localStorage.getItem("phoneHistory")
                      );
                      phoneHistory.map((item) => {
                        if (item.cid === cid) {
                          item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                          item.status = false;
                        }
                      });
                      localStorage.setItem(
                        "phoneHistory",
                        JSON.stringify(phoneHistory)
                      );
                    }
                  },
                });
                break;
              case "video":
                cloudICP.dispatch.video.reject({
                  cid,
                  callback: (rsp) => {
                    if (this.logCallback) {
                      this.logCallback(
                        UMPSDK.logInfoFormat(
                          "拒接视频点呼" + JSON.stringify(rsp)
                        )
                      );
                    }
                  },
                });
                break;
              case "dispatch":
                cloudICP.dispatch.video.reject({
                  cid,
                  callback: (rsp) => {
                    if (this.logCallback) {
                      this.logCallback(
                        UMPSDK.logInfoFormat(
                          "拒接视频分发" + JSON.stringify(rsp)
                        )
                      );
                    }
                  },
                });
                break;
            }
            return;
          }
          this.callerCard(data);
        },
      });
      // 注册通话事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnCallConnect",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnCallConnect", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "建立连接事件OnCallConnect" + JSON.stringify(data)
              )
            );
          }
          // 语音呼入或呼出
          if (
            ["2003", "2007"].includes(data.rsp) &&
            (data.value.calltype === "voice" || data.value.calltype === "halfdial")
          ) {
            this.openVoiceDialog(data, this.voice.style);
          }
          // 视频呼叫呼入或者呼出
          if (
            ["3003", "3006"].includes(data.rsp) &&
            data.value.calltype === "video"
          ) {
            this.openVideoDialog(data, this.cardStyle.videoStyle);
          }
          // 监控呼入或呼出连接
          if (
            ["3003", "3006"].includes(data.rsp) &&
            ["monitor", "dispatch"].includes(data.value.calltype)
          ) {
            this.openMonitorDialog(data, this.cardStyle.monitorStyle);
          }
        },
      });
      // 注册通话挂机事件
      cloudICP.dispatch.event.register({
        eventType: "VoiceNotify",
        eventName: "OnCallRelease",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("VoiceNotify", "OnCallRelease", data);
          if (this.logCallback) {
            const closeMonitorHandler = (cid, dialogDom) => {
              this.clearTimerHandler("monitorTimer", cid);
              delete this.dispatchArr[cid];
              dialogDom.remove();
              this.idMap = this.idMap.filter((item) => item.cid !== cid);
              cloudICP.dispatch.video.release({
                cid,
                callback: (rsp) => {
                  if (this.logCallback) {
                    this.logCallback(
                      UMPSDK.logInfoFormat("监控主动挂断" + JSON.stringify(rsp))
                    );
                  }
                  if (this.player[`player${cid}`]) {
                    this.player[`player${cid}`].stop();
                    this.player[`player${cid}`] = null;
                    delete this.player[`player${cid}`];
                  }
                },
              });
            };
            const toClose = this.idMap.find(
              (v) => v.cid === data.value.cid
            )?.dialogDom;
            if (toClose) {
              closeMonitorHandler(data.value.cid, toClose);
            }

            this.logCallback(
              UMPSDK.logInfoFormat(
                "通话挂机OnCallRelease" + JSON.stringify(data)
              )
            );
          }
          this.timer.isCalling = false;
          const callerCardDom = $(`#ump-sdk-caller-card-${data.value.cid}`);
          callerCardDom && callerCardDom.remove();
          // 语音非本端挂机
          if (data.rsp === "2009" && data.value.calltype === "voice") {
            // 多实例：通过 _closeVoiceInstance 清理对应 cid 的实例（含 UIManager 注销、isCalling 重算）
            if (this.voice.instances[data.value.cid]) {
              this._closeVoiceInstance(data.value.cid);
            } else {
              this.clearTimerHandler("voiceTimer", data.value.cid);
              const voiceDom = $(`#ump-sdk-voice-out-dialog-${data.value.cid}`);
              voiceDom && voiceDom.remove();
              this.timer.isCalling = Object.keys(this.voice.instances).length > 0;
            }
            // 语音挂机，修改通话记录状态，并记录结束时间
            let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
            phoneHistory.map((item) => {
              if (item.cid === data.value.cid) {
                item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                item.status = true;
              }
            });
            localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          }
          if (data.rsp === "2010" && data.value.calltype === "voice") {
            // 语音挂机，注销实例（含 UIManager 索引回收）
            if (this.voice.instances[data.value.cid]) {
              this._closeVoiceInstance(data.value.cid);
            }
            // 语音挂机，修改通话记录状态，并记录结束时间
            let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
            phoneHistory.map((item) => {
              if (item.cid === data.value.cid) {
                item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                item.status = true;
              }
            });
            localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          }
          if (data.rsp === "2011" && data.value.calltype === "voice") {
            // 语音挂机，注销实例（含 UIManager 索引回收）
            if (this.voice.instances[data.value.cid]) {
              this._closeVoiceInstance(data.value.cid);
            }
            let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
            phoneHistory.map((item) => {
              if (item.cid === data.value.cid) {
                item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                item.status = false;
              }
            });
            localStorage.setItem("phoneHistory", JSON.stringify(phoneHistory));
          }
          // 视频呼叫非本端挂机
          if (data.rsp === "3008" && data.value.calltype === "video") {
            const videoOutDom = $(
              `#ump-sdk-video-out-dialog-${data.value.cid}`
            );
            videoOutDom && videoOutDom.remove();
            this.clearTimerHandler("videoTimer", data.value.cid);
            const videoDom = $(`#ump-sdk-video-box-${data.value.cid}`);
            videoDom && videoDom.remove();
            if (this.player[`player${data.value.cid}`]) {
              this.player[`player${data.value.cid}`].stop();
              this.player[`player${data.value.cid}`] = null;
              delete this.player[`player${data.value.cid}`];
            }
          }
          // 视频监控非本端挂机
          if (
            data.rsp === "3008" &&
            ["dispatch", "monitor"].includes(data.value.calltype)
          ) {
            const videoOutDom = $(
              `#ump-sdk-video-out-dialog-${data.value.cid}`
            );
            videoOutDom && videoOutDom.remove();
            this.clearTimerHandler("monitorTimer", data.value.cid);
            delete this.dispatchArr[data.value.cid];
            const monitorDom = $(
              `#ump-sdk-monitor-out-dialog-${data.value.cid}`
            );
            const dispatchDom = $(
              `#ump-sdk-monitor-out-dialog-dispatch-dialog-mask-${data.value.cid}`
            );
            monitorDom && monitorDom.remove();
            dispatchDom && dispatchDom.remove();
            // 远端挂断：从 UIManager 注销该监控实例（索引立即释放，下次创建可复用）
            const remoteCloseMapItem = this.idMap.find(
              (item) => item.cid === data.value.cid
            );
            if (remoteCloseMapItem && remoteCloseMapItem.monitorIndex !== undefined) {
              this.ui._unregisterInstance("ump-sdk-monitor-out-dialog", remoteCloseMapItem.monitorIndex);
            }
            this.idMap = this.idMap.filter(
              (item) => item.cid !== data.value.cid
            );
            if (this.player[`player${data.value.cid}`]) {
              this.player[`player${data.value.cid}`].stop();
              this.player[`player${data.value.cid}`] = null;
              delete this.player[`player${data.value.cid}`];
            }
          }
          // 兜底：非3008（如3009/3010）结束时释放播放器，避免WebGL上下文累积
          if (["video", "monitor", "dispatch"].includes(data.value.calltype)) {
            const releasePlayerKey = `player${data.value.cid}`;
            if (this.player[releasePlayerKey]) {
              this.player[releasePlayerKey].stop();
              this.player[releasePlayerKey] = null;
              delete this.player[releasePlayerKey];
            }
          }
        },
      });
      // ===========================VoiceNotify语音状态事件==================================
      // ===========================VideoNotify视频分发相关==================================
      // 视频分发成功事件
      cloudICP.dispatch.event.register({
        eventType: "VideoNotify",
        eventName: "OnVideoDispatchSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "VideoNotify",
            "OnVideoDispatchSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "视频分发成功事件OnVideoDispatchSuccess" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.showMessage("Video_distribution_successful", "success");
          }
        },
      });
      // 视频分发成功事件
      cloudICP.dispatch.event.register({
        eventType: "VideoNotify",
        eventName: "OnVideoDispatchFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "VideoNotify",
            "OnVideoDispatchFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "视频分发失败事件OnVideoDispatchFailure" + JSON.stringify(data)
              )
            );
          }
          const des =
            this.CommunicateStatusEnum[`OnVideoDispatchFailure${data.rsp}`];
          this.showMessage(
            "Video_distribution_failed",
            "error",
            false,
            false,
            des
          );
        },
      });
      // 视频取消分发成功事件
      cloudICP.dispatch.event.register({
        eventType: "VideoNotify",
        eventName: "OnCancelVideoDispatchSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "VideoNotify",
            "OnCancelVideoDispatchSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "视频取消分发成功事件OnVideoDispatchSuccess" +
                  JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.showMessage(
              "Video_distribution_canceled_successfully",
              "success"
            );
          }
        },
      });
      // 视频取消分发失败事件
      cloudICP.dispatch.event.register({
        eventType: "VideoNotify",
        eventName: "OnCancelVideoDispatchFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "VideoNotify",
            "OnCancelVideoDispatchFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "视频取消分发失败事件OnVideoDispatchFailure" +
                  JSON.stringify(data)
              )
            );
          }
          const des =
            this.CommunicateStatusEnum[`OnVideoDispatchFailure${data.rsp}`];
          this.showMessage(
            "Video_distribution_cancellation_failed",
            "error",
            false,
            false,
            des
          );
        },
      });
      // 视频分发状态
      cloudICP.dispatch.event.register({
        eventType: "VideoNotify",
        eventName: "OnVideoDispatchStatusNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "VideoNotify",
            "OnVideoDispatchStatusNotify",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "视频分发状态OnVideoDispatchStatusNotify" + JSON.stringify(data)
              )
            );
          }
          const status =
            this.CommunicateStatusEnum[
              `OnVideoDispatchStatusNotify-${data.rsp}`
            ];
          this.changeDispatchLiDomStatus(data, status);
        },
      });
      // ===========================VideoNotify视频分发相关==================================
      //===============================MsNotify短信相关======================================
      // 短信发送通知
      cloudICP.dispatch.event.register({
        eventType: "MsNotify",
        eventName: "OnSendDispSMSResult",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MsNotify", "OnSendDispSMSResult", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "短信发送通知OnSendDispSMSResult" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.showMessage("SMS_sent_successfully", "success");
          } else {
            const des =
              this.CommunicateStatusEnum[`OnSendDispSMSResult-${data.rsp}`];
            if (des) {
              this.showMessage(
                "SMS_sending_failed",
                "error",
                false,
                false,
                des
              );
            } else {
              this.showMessage("SMS_sending_failed", "error");
            }
          }
        },
      });
      //短信接收
      cloudICP.dispatch.event.register({
        eventType: "MsNotify",
        eventName: "OnRecvDispSMSNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MsNotify", "OnRecvDispSMSNotify", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "短信接收通知OnRecvDispSMSNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 彩信发送通知
      cloudICP.dispatch.event.register({
        eventType: "MsNotify",
        eventName: "OnSendDispMMSResult",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MsNotify", "OnSendDispMMSResult", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "彩信发送通知OnSendDispMMSResult" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.showMessage("MMS_sent_successfully", "success");
          } else {
            const des =
              this.CommunicateStatusEnum[`OnSendDispMMSResult-${data.rsp}`];
            if (des) {
              this.showMessage(
                "MMS_sending_failed",
                "error",
                false,
                false,
                des
              );
            } else {
              this.showMessage("MMS_sending_failed", "error");
            }
          }
        },
      });
      //彩信接收通知
      cloudICP.dispatch.event.register({
        eventType: "MsNotify",
        eventName: "OnRecvDispMMSNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("MsNotify", "OnRecvDispMMSNotify", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "彩信接收通知OnRecvDispMMSNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      //===============================MsNotify短信相关======================================
      //============================GroupCallNotify群组相关==================================
      // 注册组呼开始事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallPTTStart",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallPTTStart",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼开始OnTalkingGroupCallPTTStart" + JSON.stringify(data)
              )
            );
          }
          this.Emergency.push("普通组呼");
          this.openGroupDialog(data, this.group.style);
          this.subscribGroupIsdn.forEach((ite) => {
            if (ite.groupId === data.value.grpid) {
              ite.cid = data.value.cid;
            }
          });
        },
      });
      // 注册紧急组呼开始事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGourpEmergencyCallStart",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGourpEmergencyCallStart",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "紧急组呼开始OnTalkingGourpEmergencyCallStart" +
                  JSON.stringify(data)
              )
            );
          }
          this.Emergency.push("紧急组呼");
          this.openGroupDialog(data, this.group.style);
          this.subscribGroupIsdn.forEach((ite) => {
            if (ite.groupId === data.value.grpid) {
              ite.cid = data.value.cid;
            }
          });
        },
      });
      // 注册组呼发起失败事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼发起失败OnTalkingGroupCallFailure" + JSON.stringify(data)
              )
            );
          }
          this.showMessage("Group_call_initiation_failed", "error");
        },
      });
      // 注册组呼抢权或放权失败事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallPTTFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallPTTFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼抢权或放权失败OnTalkingGroupCallPTTFailure" +
                  JSON.stringify(data)
              )
            );
          }
          this.showMessage("Group_call_preemption_elease_failed", "error");
        },
      });
      // 注册组呼权限更新事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallPTTNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallPTTNotify",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼权限更新OnTalkingGroupCallPTTNotify" + JSON.stringify(data)
              )
            );
          }
          this.openGroupDialog(data, this.group.style);
        },
      });
      // 注册组呼资源通知
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnGroupCallStatusNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnGroupCallStatusNotify",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼资源通知OnGroupCallStatusNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 注册组呼空闲事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallPTTIdle",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallPTTIdle",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼空闲OnTalkingGroupCallPTTIdle" + JSON.stringify(data)
              )
            );
          }
          this.Emergency = [];
          this.openGroupDialog(data, this.group.style);
        },
      });
      // 注册组呼抢权或放权成功事件
      cloudICP.dispatch.event.register({
        eventType: "GroupCallNotify",
        eventName: "OnTalkingGroupCallPTTSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "GroupCallNotify",
            "OnTalkingGroupCallPTTSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "组呼抢权或放权成功OnTalkingGroupCallPTTSuccess" +
                  JSON.stringify(data)
              )
            );
          }
          this.openGroupDialog(data, this.group.style);
        },
      });
      //============================PhoneConfNotify会议相关==================================
      // 增加与会成员成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnAddConfMembersSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnAddConfMembersSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "增加与会成员成功OnAddConfMembersSuccess" + JSON.stringify(data)
              )
            );
            that.showMessage("Adding_participants_successfully", "success");
          }
        },
      });
      // 增加与会成员失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnAddConfMembersFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnAddConfMembersFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "增加与会成员失败OnAddConfMembersFailure" + JSON.stringify(data)
              )
            );
            that.showMessage(
              `Adding_participants_failed`,
              "error",
              false,
              false,
              data.rsp
            );
          }
        },
      });
      // 创建音视频会议成功通知
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnCreateConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnCreateConfSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "音视频会议创建成功OnCreateConfSuccess" + JSON.stringify(data)
              )
            );
          }
          this.metting.infoMation = data;
        },
      });
      // 创建音视频会议失败通知
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnCreateConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnCreateConfFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "音视频会议创建失败OnCreateConfFailure" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "-40205") {
            this.showMessage(
              "Audio_and_video_conference_SMC_interface",
              "error"
            );
          } else if (data.rsp === "-40200") {
            this.showMessage("does_not_exist", "error");
          } else if (data.rsp === "-40206") {
            this.showMessage("system_is_disconnected", "error");
          } else if (data.rsp === "-40204") {
            this.showMessage("Creating_a_conference", "error");
          } else if (data.rsp === "-40203") {
            this.showMessage("Not_chair", "error");
          } else if (data.rsp === "-40202") {
            this.showMessage("Not_joined_the_conference", "error");
          } else {
          }
        },
      });
      // 会议状态通知
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfStatusNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnConfStatusNotify",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "会议状态通知OnConfStatusNotify" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            this.metting.Attendees = Object.assign({}, data.value);
            let confMembersList = data.value.confMembersStatus;
            this.metting.memberList = [];
            $(".ump-sdk-metting-right-userList-top").remove();
            if (confMembersList && confMembersList.length > 0) {
              confMembersList.map((items, index) => {
                // 将主持人置顶
                if (items.number == data.value.confStatus.chair) {
                  confMembersList.unshift(confMembersList.splice(index, 1)[0]);
                }
                if (items.participantStatus === "Connected") {
                  // 收集入会人员用于多屏广播
                  let result = this.metting.memberList.every((item) => {
                    return item.number !== items.number;
                  });
                  if (result) {
                    this.metting.memberList.push(items);
                  }
                }
              });
              this.metting.unJoinMetting = [];
              confMembersList.forEach((item, index) => {
                if (item.participantStatus === "Disconnected") {
                  // 获取未入会成员集合
                  this.metting.unJoinMetting.push(item.number);
                }
                const Dom = $(`<div class="ump-sdk-metting-right-userList-top">
               <div class="ump-sdk-metting-right-userList-icon"></div>
               <div class="ump-sdk-metting-right-userList-Emcee ump-sdk-metting-right-userList-Emcee-${
                 item.number
               }"><span class="ump-sdk-metting-right-user-Emcee-${
                  item.number
                }">${
                  this.dict["Host"]
                }</span><div style="display:flex"><span class="ump-sdk-metting-right-userList-Emcee-name"  title="${
                  item.name ? item.name : item.number
                }">${
                  item.name ? item.name : item.number
                }</span>（<span class="ump-sdk-metting-right-userList-Emcee-isdn">${
                  item.number
                }</span>）</div></div>
               <div class="ump-sdk-metting-right-userList-Horne ump-sdk-metting-right-userList-Horne-${
                 item.number
               }"></div>
               <div class="ump-sdk-metting-right-userList-MIC ump-sdk-metting-right-userList-MIC-${
                 item.number
               }" isdn="${item.number}" chair="${
                  data.value.confStatus.chair
                }" data-i18n-title="Unmute" title="${this.dict["Unmute"]}"></div>
               <div class="ump-sdk-metting-right-userList-talking ump-sdk-metting-right-userList-talking-${
                 item.number
               }" isdn="${item.number}" chair="${
                  data.value.confStatus.chair
                }" data-i18n-title="Mute" title="${this.dict["Mute"]}"></div>
               <div class="ump-sdk-metting-right-userList-unconnected ump-sdk-metting-right-userList-unconnected-${
                 item.number
               }" data-i18n-title="Member_left" title="${this.dict["Member_left"]}"></div>
               <div class="ump-sdk-meeting-right-userList-menu ump-sdk-meeting-right-userList-menu-${
                 item.number
               }" index="${index}">
                <div class="ump-sdk-metting-right-meetingContextMenu-box" index="${index}">
                  <ul class="ump-sdk-metting-right-meetingContextMenu-ul">
                     <li data-i18n="Transfer_Chair" class="ump-sdk-metting-right-meetingContextMenu-li ump-sdk-metting-right-meetingContextMenu-li-chairperson" isdn="${
                       item.number
                     }">${this.dict["Transfer_Chair"]}</li>
                     <li data-i18n="Re_call" class="ump-sdk-metting-right-meetingContextMenu-li ump-sdk-metting-right-meetingContextMenu-li-Recall" isdn="${
                       item.number
                     }">${this.dict["Re_call"]}</li>
                     <li data-i18n="Remove_Venue" class="ump-sdk-metting-right-meetingContextMenu-li ump-sdk-metting-right-meetingContextMenu-li-Remove" isdn="${
                       item.number
                     }">${this.dict["Remove_Venue"]}</li>
                     <li data-i18n="Hang_Meeting" style="display: none" class="ump-sdk-metting-right-meetingContextMenu-li" isdn="${item}">${this.dict["Hang_Meeting"]}</li>
                  </ul>
                </div>
               </div>
                </div>`);
                $("#ump-sdk-metting-right-userList-otherUser").append(Dom);
                // 获取dom节点，根据会议状态通知，更新dom节点渲染内容
                const Emcee = document.getElementsByClassName(
                  `ump-sdk-metting-right-user-Emcee-${item.number}`
                )[0];
                if (Emcee) {
                  if (item.number == data.value.confStatus.chair) {
                    // 会议主席
                    Emcee.style.display = "block";
                  } else {
                    Emcee.style.display = "none";
                  }
                }
                const chairperson = document.getElementsByClassName(
                  `ump-sdk-meeting-right-userList-menu-${item.number}`
                )[0];
                if (chairperson) {
                  if (
                    data.value.confStatus.chair === this.isdn &&
                    item.number !== this.isdn
                  ) {
                    chairperson.style.display = "block";
                  } else {
                    chairperson.style.display = "none";
                  }
                }
                const Horne = document.getElementsByClassName(
                  `ump-sdk-metting-right-userList-Horne-${item.number}`
                )[0];
                if (Horne) {
                  if (item.number == data.value.confStatus.broadcast) {
                    // 正在被广播的成员
                    Horne.style.display = "block";
                  } else {
                    Horne.style.display = "none";
                  }
                }

                const MIC = document.getElementsByClassName(
                  `ump-sdk-metting-right-userList-MIC-${item.number}`
                )[0];
                const talking = document.getElementsByClassName(
                  `ump-sdk-metting-right-userList-talking-${item.number}`
                )[0];
                if (MIC && talking) {
                  if (item.isMute == 1) {
                    // 是否静音
                    MIC.style.display = "block";
                    talking.style.display = "none";
                  } else {
                    MIC.style.display = "none";
                    talking.style.display = "block";
                  }
                  if (item.participantStatus === "Disconnected") {
                    MIC.style.display = "none";
                    talking.style.display = "none";
                  }
                }
                const unconnected = document.getElementsByClassName(
                  `ump-sdk-metting-right-userList-unconnected-${item.number}`
                )[0];
                if (unconnected) {
                  if (item.participantStatus === "Disconnected") {
                    // 是否入会
                    unconnected.style.display = "block";
                  } else {
                    unconnected.style.display = "none";
                  }
                  const audio = document.getElementsByClassName(
                    "ump-sdk-metting-audio"
                  )[0];
                  const mute = document.getElementsByClassName(
                    "ump-sdk-metting-mute"
                  )[0];
                  if (item.number == this.isdn) {
                    if (item.isMute === "1") {
                      this.metting.MicTarget = false;
                      audio.style.display = "none";
                      mute.style.display = "block";
                    } else {
                      this.metting.MicTarget = true;
                      audio.style.display = "block";
                      mute.style.display = "none";
                    }
                  }
                }
                const mettingOnlineDom = document.getElementById(
                  "ump-sdk-metting-right-participant-online"
                );
                const mettingTotleDom = document.getElementById(
                  "ump-sdk-metting-right-participant-totle"
                );
                if (mettingTotleDom) {
                  mettingTotleDom.innerText = confMembersList.length
                    ? confMembersList.length
                    : 0;
                }
                if (mettingOnlineDom) {
                  mettingOnlineDom.innerText = confMembersList.length
                    ? confMembersList.length - this.metting.unJoinMetting.length
                    : 0;
                }
              });
            }
            let dom = document.getElementById("ump-sdk-metting-endConference"); //根据Id获取元素
            if (this.isdn == data.value.confStatus.chair) {
              if (dom) {
                dom.innerText = this.dict["End_meeting"];
              }
            } else {
              if (dom) {
                dom.innerText = this.dict["Leave_meeting"];
              }
            }
            // 根据本端是否为主席进行模块展示和隐藏
            const meetRightActionDom = document.getElementsByClassName(
              "ump-sdk-metting-right-userList-fotterAction"
            )[0];
            const meetlayoutSetDom = document.getElementsByClassName(
              "ump-sdk-metting-headerInfo-TimesBox-videoLayout-set"
            )[0];
            const meetActiveDom = document.getElementsByClassName(
              "ump-sdk-metting-requests"
            )[0];
            if (data.value.confStatus.chair !== this.isdn) {
              meetRightActionDom.style.display = "none";
              meetlayoutSetDom.style.display = "none";
              meetActiveDom.style.display = "none";
            } else {
              if (meetRightActionDom && meetlayoutSetDom && meetActiveDom) {
                meetRightActionDom.style.display = "flex";
                meetlayoutSetDom.style.display = "block";
                meetActiveDom.style.display = "block";
              }
            }
          }
        },
      });
      // 结束会议成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnEndConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnEndConfSuccess", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "结束会议成功OnEndConfSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 结束会议失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnEndConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnEndConfFailure", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "结束会议失败OnEndConfFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 订阅会议成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnSubscribeConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnSubscribeConfSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "订阅会议成功OnSubscribeConfSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 订阅会议失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnSubscribeConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnSubscribeConfFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "订阅会议失败OnSubscribeConfFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 去订阅会议成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnsubscribeConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnsubscribeConfSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "去订阅会议成功OnUnsubscribeConfSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 去订阅会议失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnsubscribeConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnsubscribeConfFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "去订阅会议失败OnUnsubscribeConfFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 会议呼出回铃事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfDialOutRinging",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnConfDialOutRinging",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "会议呼出回铃事件OnConfDialOutRinging" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 会议呼入振铃事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfDialInRinging",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnConfDialInRinging",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "会议呼入振铃事件OnConfDialInRinging" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "3002" || data.rsp === "2002") {
            // 视频会议呼入振铃事件
            this.callerCard(data);
          }
        },
      });
      // 会议通话事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfConnect",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnConfConnect", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "会议通话事件OnConfConnect" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "3006" || data.rsp === "2007") {
            // 视频呼入会议通话事件
            this.openMettingDialog(data, this.metting.style);
            let dom = document.getElementById("ump-sdk-metting-endConference"); //根据Id获取元素
            if (dom) {
              dom.innerText = this.dict["Leave_meeting"];
            }
          }
          if (data.rsp === "3003" || data.rsp === "2003") {
            // 视频呼出会议通话事件
            this.openMettingDialog(data, this.metting.style);
            console.log(
              this.metting.infoMation,
              "==========infoMation========="
            );
            let dom = document.getElementById("ump-sdk-metting-endConference"); //根据Id获取元素
            if (dom && this.metting.isJoin) {
              dom.innerText = this.dict["End_meeting"];
            }
            // this.conferenceVideoWall(data) // 广播会议
          }
          let meetingHistory = JSON.parse(
            localStorage.getItem("meetingHistory")
          );
          data.value.creater = `${data.value.caller} ${this.dict["Create_meeting"]}`;
          data.value.startTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
          meetingHistory.push(data.value);
          localStorage.setItem(
            "meetingHistory",
            JSON.stringify(meetingHistory)
          );
        },
      });
      // 会议释放事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfRelease",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnConfRelease", data);
          // 会议结束（3008/3009/3010/3013）时释放WebGL播放器，避免上下文累积
          if (["3008", "3009", "3010", "3013"].includes(data.rsp)) {
            this.releasePlayerByCid(data.value?.cid);
          }
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "会议释放事件OnConfRelease" + JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "3008") {
            // 视频非本端挂机事件
            UMPSDK.logInfoFormat("视频非本端挂机事件" + JSON.stringify(data));
            const dom = document.getElementById(
              `ump-sdk-metting-out-dialog-${data.value.confId}`
            );
            if (dom) {
              dom.remove();
            }
            this.showMessage("meeting_has_ended", "warning");
          }
          if (data.rsp === "3009") {
            // 视频本端挂机事件
            UMPSDK.logInfoFormat("视频本端挂机事件" + JSON.stringify(data));
          }
          if (data.rsp === "3010") {
            // 视频请求被取消
            UMPSDK.logInfoFormat("视频本端挂机事件" + JSON.stringify(data));
          }
          if (data.rsp === "3013") {
            // 视频对端正忙
            UMPSDK.logInfoFormat("视频对端正忙" + JSON.stringify(data));
          }
        },
      });
      // 会议通话失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnConfFailure", data);
          if (this.logCallback) {
            const des =
              this.CommunicateStatusEnum[`OnDialOutFailure-${data.rsp}`];
            this.logCallback(
              UMPSDK.logInfoFormat(
                `${des}-OnConfFailure` + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 静音会议成员成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnMuteConfMemberSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnMuteConfMemberSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "静音会议成员成功OnMuteConfMemberSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 静音会议成员失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnMuteConfMemberFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnMuteConfMemberFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "静音会议成员失败OnMuteConfMemberFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 取消静音会议成员成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnmuteConfMemberSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnmuteConfMemberSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "取消静音会议成员成功OnUnmuteConfMemberSuccess" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 取消静音会议成员失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnmuteConfMemberFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnmuteConfMemberFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "取消静音会议成员失败OnUnmuteConfMemberFailure" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 静音会议成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnMuteConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnMuteConfSuccess", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "静音会议成功OnMuteConfSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 静音会议失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnMuteConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("PhoneConfNotify", "OnMuteConfFailure", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "静音会议失败OnMuteConfFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 取消静音会议成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnmuteConfSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnmuteConfSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "取消静音会议成功OnUnmuteConfSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 取消静音会议失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnUnmuteConfFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnUnmuteConfFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "取消静音会议失败OnUnmuteConfFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 查看调度员所在的会议信息结果
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnQueryConfListByAttendeeResult",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnQueryConfListByAttendeeResult",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "查看调度员所在的会议信息结果OnQueryConfListByAttendeeResult" +
                  JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            let list = data.value.confInfos;
            if (list.length > 0) {
              list.forEach((item) => {
                // 清空用户未结束会议，然后再创建新的会议
                let param = {
                  confId: item.confId,
                  callback: function (data) {},
                };
                console.log(
                  "清空用户未结束会议，然后再创建新的会议❌❌❌❌❌❌"
                );
                cloudICP.dispatch.conf.endConf(param);
              });
            }
          }
        },
      });
      // 查询会议列表结果-成功事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnRecvConfListNotifySuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnRecvConfListNotifySuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "查询会议列表结果-成功事件OnRecvConfListNotifySuccess" +
                  JSON.stringify(data)
              )
            );
          }
          if (data.rsp === "0") {
            if (data.value.length > 0) {
            } else {
              this.showMessage("Details_of_the_meeting_are_empty", "error");
            }
          }
        },
      });
      // 查询会议列表结果-失败事件
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnRecvConfListNotifyFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnRecvConfListNotifyFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "查询会议列表结果-失败事件OnRecvConfListNotifyFailure" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 广播与会者成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnBroadcastConfMemberSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnBroadcastConfMemberSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "广播与会者成功OnBroadcastConfMemberSuccess" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 广播与会者失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnBroadcastConfMemberFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnBroadcastConfMemberFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "广播与会者失败OnBroadcastConfMemberFailure" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 重呼成员成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnCallConfMemberSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnCallConfMemberSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "重呼成员成功OnCallConfMemberSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 重呼成员失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnCallConfMemberFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnCallConfMemberFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "重呼成员失败OnCallConfMemberFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 切换会议主席成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfSetChairmanSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnConfSetChairmanSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "切换会议主席成功OnConfSetChairmanSuccess" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 切换会议主席失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnConfSetChairmanFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnConfSetChairmanFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "切换会议主席失败OnConfSetChairmanFailure" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 删除成员成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnDelConfMembersSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnDelConfMembersSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "删除成员成功OnDelConfMembersSuccess" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 删除成员失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnDelConfMembersFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnDelConfMembersFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "删除成员失败OnDelConfMembersFailure" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 广播多画面成功
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnBroadcastMixPictureSuccess",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnBroadcastMixPictureSuccess",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "广播多画面成功OnBroadcastMixPictureSuccess" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      // 广播多画面失败
      cloudICP.dispatch.event.register({
        eventType: "PhoneConfNotify",
        eventName: "OnBroadcastMixPictureFailure",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "PhoneConfNotify",
            "OnBroadcastMixPictureFailure",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "广播多画面失败OnBroadcastMixPictureFailure" +
                  JSON.stringify(data)
              )
            );
          }
        },
      });
      //============================ModuleNotify模块状态通知==================================
      // 模块掉线
      cloudICP.dispatch.event.register({
        eventType: "ModuleNotify",
        eventName: "OnDisConnection",
        callback: (data) => {
          this.removeMsgDom();
          console.log("模块掉线", data);
          this.isUMPUserOut = true;
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("ModuleNotify", "OnDisConnection", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "模块掉线OnDisConnection" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 模块链接成功
      cloudICP.dispatch.event.register({
        eventType: "ModuleNotify",
        eventName: "OnConnection",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("ModuleNotify", "OnConnection", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "模块连接成功OnConnection" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 用户被踢出
      cloudICP.dispatch.event.register({
        eventType: "ModuleNotify",
        eventName: "OnDispatchKickOutNotifyEvent",
        callback: (data) => {
          console.log("用户被踢出", data);
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "ModuleNotify",
            "OnDispatchKickOutNotifyEvent",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "用户被踢出OnDispatchKickOutNotifyEvent" + JSON.stringify(data)
              )
            );
          }
        },
      });
      // 账号被删除
      cloudICP.dispatch.event.register({
        eventType: "ModuleNotify",
        eventName: "OnDeleteAccountNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler(
            "ModuleNotify",
            "OnDeleteAccountNotify",
            data
          );
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "账号被删除OnDeleteAccountNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      //============================ModuleNotify模块状态通知==================================

      //============================GisNotify-GIS状态通知==================================
      // GIS上报通知
      cloudICP.dispatch.event.register({
        eventType: "GisNotify",
        eventName: "OnRecvGISNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("GisNotify", "OnRecvGISNotify", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "GIS上报通知OnRecvGISNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });

      cloudICP.dispatch.event.register({
        eventType: "GisNotify",
        eventName: "OnRecvGISTrackNotify",
        callback: (data) => {
          // UMPSDK触发注册事件
          this.sdkRegisterHandler("GisNotify", "OnRecvGISTrackNotify", data);
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "终端gis历史轨迹通知OnRecvGISNotify" + JSON.stringify(data)
              )
            );
          }
        },
      });
      //============================GisNotify-GIS状态通知==================================
    }
    // 来电卡片
    callerCardStyle(style) {
      this.voice.style = style ? style : "";
      this.cardStyle.voiceStyle = style ? style : "";
    }
    callerCard(data, id = undefined) {
      this.timer.isCalling = true;

      // 获取 caller-card 的完整配置（默认值 + 用户通过 ump.ui.setStyle 设置的覆盖值）
      // 业务方法传入的 style 参数（this.voice.style）优先级最高，会覆盖 UIManager 中的配置
      const uiConfig = this.ui._getSingleConfig("ump-sdk-caller-card");
      const mergedStyle = this.ui._mergeDeep(uiConfig, this.voice.style || {});

      // 根据 position/offsetX/offsetY 计算 CSS 定位
      const posCss = this.ui._calcPosition(
        mergedStyle.position,
        mergedStyle.offsetX,
        mergedStyle.offsetY
      );

      // 字号/按钮尺寸：从配置读取
      const { tipFontSize, titleFontSize, closeSize } = UMPSDK.getScaledSizes(
        id,
        {
          tipFontSize: mergedStyle.tipFontSize,
          titleFontSize: mergedStyle.titleFontSize,
          closeSize: mergedStyle.closeSize,
        }
      );

      const cardDom = $(
        `<div class="ump-sdk ump-sdk-communicate-card ump-sdk-caller-card" style="background:${
          mergedStyle.bgColor
        };left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};transform:${posCss.transform || "none"};margin-left:${posCss.marginLeft || "0"};width:${
          mergedStyle.width
        };height:${mergedStyle.height};border-color:${mergedStyle.borderColor}"
        }" data-ui-id="ump-sdk-caller-card" id=${"ump-sdk-caller-card-" + data.value.cid}>
          <div class="ump-sdk-caller-card-title" style="font-size:${titleFontSize}px">${
            data.value?.calltype === "dispatch"
              ? data.value.src
              : data.value.caller
          }</div>
          <div class="ump-sdk-caller-card-tip" data-time="0" style="font-size:${tipFontSize}px">${
            this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          }${this.dict["Call_incoming"]}</div>
          <div class="ump-sdk-caller-card-bottom">
            <div class="ump-sdk-caller-card-answer" style="width:${closeSize}px;height:${closeSize}px"></div>
            <div class="ump-sdk-caller-card-hang-up" style="width:${closeSize}px;height:${closeSize}px"></div>
          </div>
        </div>`
      );
      // 存储 caller-card DOM，供 UIManager 实时刷新样式时定位
      this.callerCardDom = cardDom;
      $("body").append(cardDom);
      $(".ump-sdk-caller-card-answer").click(() => {
        cardDom.remove();
        // 语音呼入接听场景
        if (data.rsp === "2002") {
          if (data.eventName === "OnConfDialInRinging") {
            // 如果事件类型是视频会议呼入
            cloudICP.dispatch.conf.acceptAudioConf({
              cid: data.value.cid,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "音频会议被动入会接受" + JSON.stringify(rsp)
                    )
                  );
                }
              },
            });
          } else {
            // 如果事件类型是其他
            this.createVoiceDialogDom(data, this.cardStyle.voiceStyle);
            cloudICP.dispatch.voice.answer({
              cid: data.value.cid,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("语音接听来电" + JSON.stringify(rsp))
                  );
                }
              },
            });
          }
        }
        // 视频呼入接听场景
        if (data.rsp === "3002") {
          if (data.eventName === "OnConfDialInRinging") {
            // 如果事件类型是视频会议呼入
            if (this.mode === "explore_more" && !id)
              return this.showMessage("playerContainerID is invalid", "error");
            cloudICP.dispatch.conf.acceptVideoConf({
              cid: data.value.cid,
              windowInfo: {
                width: 800,
                height: 450,
                mode: this.mode === "explore_more" ? undefined : "wssflow",
                videoResizeMode: 0,
              },
              playerContainerID: id,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "视频会议被动入会接受" + JSON.stringify(rsp)
                    )
                  );
                }
              },
            });
          } else {
            if (this.mode === "explore_more" && !id)
              return this.showMessage("playerContainerID is invalid", "error");
            // 如果事件类型是其他
            cloudICP.dispatch.video.answer({
              cid: data.value.cid,
              windowInfo: {
                width: 800,
                height: 450,
                videoConfLocalWindow: false,
                mode: this.mode === "explore_more" ? undefined : "wssflow",
                videoResizeMode: 0,
              },
              playerContainerID: id,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("视频接听来电" + JSON.stringify(rsp))
                  );
                }
              },
            });
          }
        }
        // 视频分发接听场景
        if (data.rsp === "3011") {
          if (this.mode === "explore_more" && !id)
            return this.showMessage("playerContainerID is invalid", "error");
          this.idMap.push({
            target: data.value.callee,
            id: "",
          });
          this.createMonitorDialogDom(data, this.cardStyle.monitorStyle);
          cloudICP.dispatch.video.answer({
            cid: data.value.cid,
            windowInfo: {
              width: 800,
              height: 450,
              videoConfLocalWindow: false,
              mode: this.mode === "explore_more" ? undefined : "wssflow",
              videoResizeMode: 0,
            },
            playerContainerID: id,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("视频分发来电" + JSON.stringify(rsp))
                );
              }
            },
          });
        }
      });
      $(".ump-sdk-caller-card-hang-up").click(() => {
        this.timer.isCalling = false;
        cardDom.remove();
        // 语音呼入拒接场景
        if (data.rsp === "2002") {
          cloudICP.dispatch.voice.reject({
            cid: data.value.cid,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("语音拒接来电" + JSON.stringify(rsp))
                );
                // 拒绝来电，修改通话记录状态，并记录结束时间
                let phoneHistory = JSON.parse(
                  localStorage.getItem("phoneHistory")
                );
                phoneHistory.map((item) => {
                  if (item.cid === data.value.cid) {
                    item.endTime = UMPSDK.dateFormat("YYYY-MM-DD hh:mm");
                    item.status = false;
                  }
                });
                localStorage.setItem(
                  "phoneHistory",
                  JSON.stringify(phoneHistory)
                );
              }
            },
          });
        }
        // 视频呼入拒接场景
        if (data.rsp === "3002") {
          if (data.eventName === "OnConfDialInRinging") {
            // 如果事件类型是视频会议呼入
            cloudICP.dispatch.conf.rejectVideoConf({
              cid: data.value.cid,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "视频会议被动入会拒绝" + JSON.stringify(rsp)
                    )
                  );
                }
              },
            });
          } else {
            cloudICP.dispatch.video.reject({
              cid: data.value.cid,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("视频拒接来电" + JSON.stringify(rsp))
                  );
                }
              },
            });
          }
        }
        // 视频分发拒接场景
        if (data.rsp === "3011") {
          cloudICP.dispatch.video.reject({
            cid: data.value.cid,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("视频分发拒接" + JSON.stringify(rsp))
                );
              }
            },
          });
        }
      });
    }
    // 语音点呼
    initVoiceHandler() {
      /**
       * 打开语音呼叫组件
       * @param target 对端号码
       * @param style 卡片样式
       */
      this.voice.dial = (target, style, id) => {
        this.voice.id = id; // 传入id时，为内嵌模式，获取id
        if (this.timer.isCalling) {
          this.showMessage("please_try_again_later", "warning");
          return;
        }
        if (!target) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        const param = {
          to: target,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("发起语音点呼" + JSON.stringify(rsp))
              );
            }
            this.cardStyle.voiceStyle = style;
            this.voice.style = style;
          },
        };
        cloudICP.dispatch.voice.dial(param);
      };
       // 半双工点呼发起/抢话
      this.voice.halfDial = (target, style, id) => {
        this.voice.id = id; // 传入id时，为内嵌模式，获取id
        if (!target) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        const param = {
          to: target,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("半双工点呼发起/抢话" + JSON.stringify(rsp))
              );
            }
            this.cardStyle.voiceStyle = style;
            this.voice.style = style;
          },
        };
        cloudICP.dispatch.voice.halfDial(param);
      };
    // 发起PSTN/PLMN电话呼叫
    this.voice.dialout = (target, style, id) => {
        this.voice.id = id; // 传入id时，为内嵌模式，获取id
        if (this.timer.isCalling) {
          this.showMessage("please_try_again_later", "warning");
          return;
        }
        if (!target) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        const param = {
          to: target,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("发起PSTN/PLMN电话呼叫" + JSON.stringify(rsp))
              );
            }
            this.cardStyle.voiceStyle = style;
            this.voice.style = style;
          },
        };
        cloudICP.dispatch.voice.dialout(param);
      };
    // 发起PSTN/PLMN电话呼叫广播
    this.voice.dialoutBroadcast = (target, style, id) => {
        this.voice.id = id; // 传入id时，为内嵌模式，获取id
        if (this.timer.isCalling) {
          this.showMessage("please_try_again_later", "warning");
          return;
        }
        if (!target) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        const param = {
          to: target.to,
          audioFile: target.audioFile || undefined,
          audioBase64: target.audioBase64 || undefined,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("发起PSTN/PLMN电话呼叫广播" + JSON.stringify(rsp))
              );
            }
            this.cardStyle.voiceStyle = style;
            this.voice.style = style;
          },
        };
        cloudICP.dispatch.voice.voiceBroadcast(param);
      };
    }
    createVoiceDialogDom(data, style) {
      let id = this.voice.id || ""; // 内嵌模式获取id
      this.timer.isCalling = true;

      // ump-sdk-voice-out-dialog 为多实例组件：先注册实例获取索引，再读取该实例的完整配置
      // 注意：注册必须在读取配置之前，以便 _getMultiConfig 能合并该实例的 presets
      const callee = data.value.callee;
      const voiceIndex = this.ui._registerInstance("ump-sdk-voice-out-dialog", callee, null);
      // 获取该实例的完整配置（默认值 + 事前预设 + 实例覆盖）
      // 业务方法传入的 style 参数优先级最高，会覆盖 UIManager 中的配置
      const uiConfig = this.ui._getMultiConfig("ump-sdk-voice-out-dialog", voiceIndex);
      const mergedStyle = this.ui._mergeDeep(uiConfig, style || {});

      // 内嵌模式（传 id）时，位置由容器决定，不使用 position/offsetX/offsetY
      if (id) {
        mergedStyle.posX = 0;
        mergedStyle.posY = 0;
      } else {
        // 非内嵌模式：根据 position/offsetX/offsetY 计算 CSS 定位
        const posCss = this.ui._calcPosition(
          mergedStyle.position,
          mergedStyle.offsetX,
          mergedStyle.offsetY
        );
        mergedStyle._posCss = posCss; // 暂存定位样式，供后续 DOM 拼接使用
      }

      this.style = mergedStyle; // 保持主题变更时，主叫和被叫卡片风格保持一致

      // 字号/按钮尺寸：优先使用合并后的配置值，再经过 getScaledSizes 做容器宽度自适应
      const { tipFontSize, titleFontSize, closeSize } = UMPSDK.getScaledSizes(
        id,
        {
          tipFontSize: mergedStyle.tipFontSize,
          titleFontSize: mergedStyle.titleFontSize,
          closeSize: mergedStyle.closeSize,
        }
      );
      // 半双工按钮右间距（从配置读取，默认 10px）
      const halfDialBtnMarginRight = mergedStyle.halfDialBtnMarginRight;

      // 判断是否为半双工通话，生成对应的按钮HTML
      const isHalfDial = data.value.calltype === "halfdial";
      const halfDialButtonHtml = isHalfDial ? `
        <div class="ump-sdk-voice-out-dialog-halfdial-btn"
            data-status="release"
            style="width:${closeSize}px;height:${closeSize}px;margin-right:${halfDialBtnMarginRight}px">
        <span class="halfdial-btn-text">${this.dict["HalfDial_Release"]}</span>
        </div>
      ` : '';

      // 构建 DOM 的 style 字符串：内嵌模式用原逻辑，非内嵌模式用 _posCss
      let positionStyleStr;
      if (id) {
        // 内嵌模式：保留原 posX/posY 逻辑（已被置为 0）
        positionStyleStr = `background:${mergedStyle.bgColor};right:${mergedStyle.posX};bottom:${mergedStyle.posY};width:${mergedStyle.width};height:${mergedStyle.height};border-color:${mergedStyle.borderColor}`;
      } else {
        // 非内嵌模式：使用 _calcPosition 计算的 CSS 定位
        const posCss = mergedStyle._posCss;
        positionStyleStr = `background:${mergedStyle.bgColor};left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};transform:${posCss.transform || "none"};margin-left:${posCss.marginLeft || "0"};width:${mergedStyle.width};height:${mergedStyle.height};border-color:${mergedStyle.borderColor}`;
      }

      const divDom = $(
        `<div class="ump-sdk ump-sdk-communicate-card ump-sdk-voice-out-dialog ${
          id ? "ump-sdk-communicate-dialog_embedded" : ""
        }" style="${positionStyleStr}" data-ui-index="${voiceIndex}" data-ui-id="ump-sdk-voice-out-dialog[${voiceIndex}]" id=${"ump-sdk-voice-out-dialog-" + data.value.cid}>
          <div class="ump-sdk-voice-out-dialog-title" style="font-size:${titleFontSize}px">${
          data.value.callee
        }</div>
          <div class="ump-sdk-voice-out-dialog-tip" data-time="0" style="font-size:${tipFontSize}px">${
          this.dict["Speech_call"]
        }-${
          data.rsp === "2002"
            ? this.dict["Connecting"]
            : this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
        }</div>
          <div class="ump-sdk-voice-out-dialog-buttons" style="display:flex;align-items:center;justify-content:center">
              ${halfDialButtonHtml}
              <div class="ump-sdk-voice-out-dialog-hang-up" style="width:${closeSize}px;height:${closeSize}px"></div>
            </div>
        </div>`
      );
      if (id) {
        // 传入id，则弹窗嵌入到此id所在DOM内
        $(`#${id}`).append(divDom);
      } else {
        // 无id，则弹窗嵌入到body内
        $("body").append(divDom);
      }
      // 应用自定义 HTML 属性（attrs），如 data-app="123"，作用于组件根 DOM
      if (mergedStyle && mergedStyle.attrs && typeof mergedStyle.attrs === "object") {
        divDom.attr(mergedStyle.attrs);
      }
      this.voice.id = ""; // 重置id
      // 写入实例集合（按 cid 索引，cid 天然唯一）
      this.voice.instances[data.value.cid] = {
        dom: divDom,
        index: voiceIndex,
        target: callee,
      };
      // 补登记实例的 DOM 引用，供 UIManager 实时刷新样式时定位
      const instance = this.ui._findInstance("ump-sdk-voice-out-dialog", voiceIndex);
      if (instance) {
        instance.dom = divDom;
      }
    // 半双工按钮点击事件
    if (isHalfDial) {
        divDom.find(".ump-sdk-voice-out-dialog-halfdial-btn").click((e) => {
        const btn = $(e.currentTarget);
        const currentStatus = btn.attr("data-status");

        if (currentStatus === "release") {
        // 当前是释放状态，点击后发起
        const param = {
            cid: data.value.cid,
            callback: (rsp) => {
                if (this.logCallback) {
                const action = currentStatus === "release" ? "释放半双工":"发起半双工";
                this.logCallback(
                    UMPSDK.logInfoFormat(action + JSON.stringify(rsp))
                );
                }
            }
            };

            cloudICP.dispatch.voice.releaseHalfDial(param);
            btn.attr("data-status", "halfdial");
            btn.find(".halfdial-btn-text").text(this.dict["HalfDial_Dial"]);
        } else {
        // 当前是发起状态，点击后释放
        const param = {
            to: data.value.callee,
            callback: (rsp) => {
                if (this.logCallback) {
                const action = currentStatus === "release" ? "释放半双工":"发起半双工";
                this.logCallback(
                    UMPSDK.logInfoFormat(action + JSON.stringify(rsp))
                );
                }
            }
            };
            cloudICP.dispatch.voice.halfDial(param);
            btn.attr("data-status", "release");
            btn.find(".halfdial-btn-text").text(this.dict["HalfDial_Release"]);
        }
        });
    }

    // 挂断按钮点击事件
     divDom.find(".ump-sdk-voice-out-dialog-hang-up").click(() => {
        this._closeVoiceInstance(data.value.cid);
        cloudICP.dispatch.voice.release({
          cid: data.value.cid,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("语音主动挂断" + JSON.stringify(rsp))
              );
            }
          },
        });
      });
    }
    // 内部方法：关闭并清理一个语音通话实例（按 cid 索引）
    _closeVoiceInstance(cid) {
      const inst = this.voice.instances[cid];
      if (!inst) return;
      this.clearTimerHandler("voiceTimer", cid);
      inst.dom.remove();
      this.ui._unregisterInstance("ump-sdk-voice-out-dialog", inst.index);
      delete this.voice.instances[cid];
      // 仍有其他语音实例时保持 isCalling=true
      this.timer.isCalling = Object.keys(this.voice.instances).length > 0;
    }
    // 外部调用，移除语音通话组件
    reMoveVioceCallDom(cid) {
      // 支持传入 cid 移除指定实例；未传 cid 时移除最后一个活跃实例（兼容旧调用）
      let targetCid = cid;
      if (!targetCid) {
        const keys = Object.keys(this.voice.instances);
        if (keys.length === 0) return;
        targetCid = keys[keys.length - 1];
      }
      const inst = this.voice.instances[targetCid];
      if (!inst) return;
      this._closeVoiceInstance(targetCid);
      cloudICP.dispatch.voice.release({
        cid: targetCid,
        callback: (rsp) => {
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat("语音主动挂断" + JSON.stringify(rsp))
            );
          }
        },
      });
    }
    openVoiceDialog(data, style) {
      switch (data.eventName) {
        // 呼出事件
        case "OnDialOutProceeding":
          this.createVoiceDialogDom(data, style);
          break;
        // 呼出失败
        case "OnDialOutFailure":
          const tipDomFail = $(
            `#ump-sdk-voice-out-dialog-${data.value.cid} .ump-sdk-voice-out-dialog-tip`
          );
          tipDomFail.text(
            this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 振铃事件
        case "OnDialOutRinging":
          const tipDomRinging = $(
            `#ump-sdk-voice-out-dialog-${data.value.cid} .ump-sdk-voice-out-dialog-tip`
          );
          tipDomRinging.text(
            `${this.dict["Speech_call"]}-` +
              this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 通话建立
        case "OnCallConnect":
          // 计时间隔从 UIManager 多实例配置读取（按 cid 找到对应实例的 index）
          const voiceInst = this.voice.instances[data.value.cid];
          const voiceTimerInterval = voiceInst
            ? (this.ui._getMultiConfig("ump-sdk-voice-out-dialog", voiceInst.index).timerInterval || 1000)
            : 1000;
          const timer = setInterval(() => {
            const tipDom = $(
              `#ump-sdk-voice-out-dialog-${data.value.cid} .ump-sdk-voice-out-dialog-tip`
            );
            const timeNum = Number(tipDom.attr("data-time")) + 1;
            tipDom.attr("data-time", timeNum);
            tipDom.text(
              `${
                this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
              }-${UMPSDK.timeHandler(timeNum)}`
            );
          }, voiceTimerInterval);
          const obj = {
            cid: data.value.cid,
            timer,
          };
          this.timer.voiceTimer.push(obj);
          break;
      }
    }
    // 创建语音记录卡片
    initPhoneHistoryCard(
      phoneCaller,
      phoneCallee,
      phoneStartTime,
      phoneEnd,
      phoneState,
      style
    ) {
      const DOM = document.getElementById(
        "ump-sdk-communicate-phoneHistory-card"
      );
      if (DOM) {
        DOM.remove();
      }
      let phoneHistory = JSON.parse(localStorage.getItem("phoneHistory"));
      let filterArray = [];

      if (!phoneCaller && !phoneCallee && !phoneStartTime && !phoneEnd) {
        // 如果没有任何筛选条件，直接根据isdn筛选
        filterArray = phoneHistory.filter(
          (phone) => this.isdn == phone.caller || this.isdn == phone.callee
        );
      } else {
        // 进行条件筛选
        filterArray = phoneHistory.filter((phone) => {
          const phoneStart = new Date(phone.startTime);
          const phoneEndTime = new Date(phone.endTime);
          let matches = true;

          // 判断是否是当前登录isdn
          if (this.isdn != phone.caller && this.isdn != phone.callee) {
            matches = false;
          }

          // 根据 主叫 筛选
          if (phoneCaller && phone.caller.indexOf(phoneCaller) === -1) {
            matches = false;
          }

          // 根据 被叫 筛选
          if (phoneCallee && phone.callee.indexOf(phoneCallee) === -1) {
            matches = false;
          }

          // 根据 开始时间 筛选
          if (phoneStartTime && phoneStart < new Date(phoneStartTime)) {
            matches = false;
          }

          // 根据 结束时间 筛选
          if (phoneEnd && phoneEndTime > new Date(phoneEnd)) {
            matches = false;
          }

          // 过滤出开始时间和结束时间在传入范围内的记录
          if (phoneStartTime && phoneEnd) {
            const startRange = new Date(phoneStartTime);
            const endRange = new Date(phoneEnd);

            // 判断通话是否在给定的时间范围内
            if (
              !(phoneStart >= startRange && phoneStart <= endRange) && // 开始时间在范围内
              !(phoneEndTime >= startRange && phoneEndTime <= endRange) // 结束时间在范围内
            ) {
              matches = false;
            }
          }

          return matches;
        });
      }

      console.log(
        phoneState,
        typeof phoneState,
        filterArray,
        "======phoneState====="
      );
      if (phoneState !== "9") {
        filterArray = filterArray.filter((item) => {
          return item.callState == phoneState;
        });
      }
      console.log(phoneState, filterArray, "======phoneState111111=====");
      filterArray.reverse();
      if (filterArray.length > 0) {
        const historyDom = $(`
        <div class="ump-sdk ump-sdk-communicate-phoneHistory-card" id="ump-sdk-communicate-phoneHistory-card" style="${style}">
        <div class="ump-sdk-phoneHistory-title">
        <span class="ump-sdk-phoneHistory-title-name">${
          this.dict["Call_Records"]
        }</span>
        <span class="ump-sdk-phoneHistory-title-esc" id="ump-sdk-phoneHistory-title-esc"></span>
        </div>
        <div class="ump-sdk-phoneHistory-warpper">
        ${filterArray
          .map((item) => {
            return `<div class="ump-sdk-phoneHistory-body">
                   <span style="${
                     item.callState === 0 && item.status ? "" : "display:none"
                   }" class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-icon ump-sdk-phoneHistory-icon-callee0"></span>
                   <span style="${
                     item.callState === 0 && !item.status ? "" : "display:none"
                   }" class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-icon ump-sdk-phoneHistory-icon-callee1"></span>
                   <span style="${
                     item.callState === 1 && item.status ? "" : "display:none"
                   }" class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-icon ump-sdk-phoneHistory-icon-caller0"></span>
                   <span style="${
                     item.callState === 1 && !item.status ? "" : "display:none"
                   }" class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-icon ump-sdk-phoneHistory-icon-caller1"></span>
                   <span class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-caller">${
                     this.dict["Caller"]
                   }${item.caller}</span>
                   <span class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-caller">${
                     this.dict["Callee"]
                   }${item.callee}</span>
                   <span class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-startTime">${
                     item.startTime
                   }</span>
                   <span class="ump-sdk-phoneHistory-span ump-sdk-phoneHistory-endTime">${
                     item.endTime
                   }</span>
                </div>`;
          })
          .join("")}
</div>   
</div>
      `);
        $("body").append(historyDom);
      } else {
        this.showMessage("The_query_data_is_empty");
      }
      // 关闭弹窗
      $("#ump-sdk-phoneHistory-title-esc").click(() => {
        const DOMCard = document.getElementById(
          "ump-sdk-communicate-phoneHistory-card"
        );
        if (DOMCard) {
          DOMCard.remove();
        }
      });
    }
    // 创建会议记录卡片
    initMeetingHistoryCard(meetingCaller, meetingStartTime, meetingEnd, style) {
      const DOM = document.getElementById(
        "ump-sdk-communicate-meetingHistory-card"
      );
      if (DOM) {
        DOM.remove();
      }
      let meetingHistory = JSON.parse(localStorage.getItem("meetingHistory"));
      let filterArray = [];

      if (!meetingCaller && !meetingStartTime && !meetingEnd) {
        filterArray = meetingHistory.filter(
          (meeting) => this.isdn == meeting.caller
        );
      } else {
        filterArray = meetingHistory.filter((meeting) => {
          const meetingStart = new Date(meeting.startTime); // 转换会议的开始时间为 Date 对象
          let matches = true;
          //判断是否是当前登录isdn
          if (this.isdn != meeting.caller) {
            matches = false;
          }
          // 根据 会议标题 筛选
          if (meetingCaller && meeting.creater.indexOf(meetingCaller) === -1) {
            matches = false;
          }
          // 根据 开始时间 筛选
          if (meetingStartTime && meetingStart < new Date(meetingStartTime)) {
            matches = false;
          }
          // 根据 结束时间 筛选
          if (meetingEnd && meetingStart > new Date(meetingEnd)) {
            matches = false;
          }
          return matches;
        });
      }
      if (filterArray.length > 0) {
        const historyDom = $(`
        <div class="ump-sdk ump-sdk-communicate-meetingHistory-card" id="ump-sdk-communicate-meetingHistory-card" style="${style}">
        <div class="ump-sdk-meetingHistory-title">
        <span data-i18n="Conference_Records" class="ump-sdk-meetingHistory-title-name">${this.dict["Conference_Records"]}</span>
        <span class="ump-sdk-meetingHistory-title-esc" id="ump-sdk-meetingHistory-title-esc"></span>
        </div>
        <div class="ump-sdk-meetingHistory-warpper">
        ${filterArray
          .map((item) => {
            return `<div class="ump-sdk-meetingHistory-body">
                  <div>${this.dict["Meeting_Topic"]}${item.creater}</div>
                  <div>${this.dict["Meeting_Chair"]}${item.caller}</div>
                  <div>${this.dict["Meeting_Start_Time"]}${item.startTime}</div>
                </div>`;
          })
          .join("")}
</div>   
</div>
      `);
        $("body").append(historyDom);
      } else {
        this.showMessage("The_query_data_is_empty");
      }
      // 关闭弹窗
      $("#ump-sdk-meetingHistory-title-esc").click(() => {
        const DOMCard = document.getElementById(
          "ump-sdk-communicate-meetingHistory-card"
        );
        if (DOMCard) {
          DOMCard.remove();
        }
      });
    }
    // 视频呼叫
    initVideoHandler() {
      this.queryCameraAbility().then((res) => {
        this.video.dial = (target, style, id = undefined) => {
          if (this.mode === "explore_more" && !id)
            return this.showMessage("playerContainerID is invalid", "error");
          this.video.id = id; // 传入id时，为内嵌模式，保存id
          if (this.timer.isCalling) {
            this.showMessage("please_try_again_later", "warning");
            return;
          }
          if (!target) {
            this.showMessage("Please_enter_the_ISDN", "warning");
            return;
          }
          const param = {
            to: target,
            dialVideoParam: {
              fmt: res,
              showToolbar: 1,
              mode: this.mode === "explore_more" ? undefined : "wssflow",
              width: 800,
              height: 450,
              videoResizeMode: 0,
            },
            playerContainerID: id,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("发起视频点呼" + JSON.stringify(rsp))
                );
              }
              this.cardStyle.videoStyle = style;
            },
          };
          cloudICP.dispatch.video.dialVideo(param);
        };
      });
    }
    // 共享桌面
    initWindowShare() {
      this.windowShare.dial = (cid, windowName) => {
        const param = {
          cid: cid,
          windowName: windowName,
          callback: (data) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("开始共享桌面" + JSON.stringify(data))
              );
            }
          },
        };
        cloudICP.dispatch.device.startWindowShare(param);
      };
      this.windowShare.stop = (cid) => {
        const param = {
          cid: cid,
          callback: (data) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("停止共享桌面" + JSON.stringify(data))
              );
            }
          },
        };
        cloudICP.dispatch.device.stopWindowShare(param);
      };
    }
    queryCameraAbility(type) {
      // 查询摄像头能力
      return new Promise((resolve, reject) => {
        let param = {
          callback: (data) => {
            console.log(data, "sym");
            if (data.rsp === "0") {
              let abilityNum = data.camera_ability;
              let numStr = "";
              switch (true) {
                case abilityNum == 1:
                  numStr = "QCIF";
                  break;
                case abilityNum > 1 && abilityNum <= 3:
                  numStr = "CIF";
                  break;
                case abilityNum > 3 && abilityNum <= 7:
                  numStr = "D1";
                  break;
                case abilityNum > 7 && abilityNum <= 15:
                  numStr = "720P";
                  break;
                case abilityNum > 15 && abilityNum <= 31:
                  numStr = "1080P";
                  break;
                case abilityNum > 31 && abilityNum <= 63:
                  numStr = "2K";
                  break;
                case abilityNum > 63 && abilityNum <= 127:
                  numStr = "4K";
                  break;
                default:
                  numStr = type === "monitor" ? "4K" : "1080P";
                  break;
              }
              resolve(numStr);
            } else {
              resolve(type === "monitor" ? "4K" : "1080P");
            }
          },
        };
        cloudICP.dispatch.device.queryCameraAbility(param);
      });
    }
    createVideoDialogDom(data, style) {
      let id = this.video.id || ""; // 内嵌模式获取id
      this.timer.isCalling = true;

      // 获取 video-dialog 的完整配置（默认值 + 用户通过 ump.ui.setStyle 设置的覆盖值）
      // 业务方法传入的 style 参数优先级最高，会覆盖 UIManager 中的配置
      const uiConfig = this.ui._getSingleConfig("ump-sdk-video-out-dialog");
      const mergedStyle = this.ui._mergeDeep(uiConfig, style || {});

      // 内嵌模式（传 id）时，位置由容器决定，不使用 position/offsetX/offsetY
      if (id) {
        mergedStyle.posX = 0;
        mergedStyle.posY = 0;
      } else {
        // 非内嵌模式：根据 position/offsetX/offsetY 计算 CSS 定位
        const posCss = this.ui._calcPosition(
          mergedStyle.position,
          mergedStyle.offsetX,
          mergedStyle.offsetY
        );
        mergedStyle._posCss = posCss;
      }

      const { tipFontSize, titleFontSize, closeSize } = UMPSDK.getScaledSizes(
        id,
        {
          tipFontSize: mergedStyle.tipFontSize,
          titleFontSize: mergedStyle.titleFontSize,
          closeSize: mergedStyle.closeSize,
        }
      );

      // 构建 DOM 的 style 字符串：内嵌模式用原逻辑，非内嵌模式用 _posCss
      let positionStyleStr;
      if (id) {
        positionStyleStr = `background:${mergedStyle.bgColor};right:${mergedStyle.posX};bottom:${mergedStyle.posY};width:${mergedStyle.width};height:${mergedStyle.height};border-color:${mergedStyle.borderColor}`;
      } else {
        const posCss = mergedStyle._posCss;
        positionStyleStr = `background:${mergedStyle.bgColor};left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};transform:${posCss.transform || "none"};margin-left:${posCss.marginLeft || "0"};width:${mergedStyle.width};height:${mergedStyle.height};border-color:${mergedStyle.borderColor}`;
      }

      const divDom = $(
        `<div class="ump-sdk ump-sdk-communicate-card ump-sdk-video-out-dialog ${
          id ? "ump-sdk-communicate-dialog_embedded" : ""
        }" style="${positionStyleStr}" data-ui-id="ump-sdk-video-out-dialog" id=${"ump-sdk-video-out-dialog-" + data.value.cid}>
          <div class="ump-sdk-video-out-dialog-title" style="font-size:${titleFontSize}px">${
          data.value.callee
        }</div>
          <div class="ump-sdk-video-out-dialog-tip" data-time="0"  style="font-size:${tipFontSize}px">${
          this.dict["Video_call"]
        }-${this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]}</div>
          <div class="ump-sdk-video-out-dialog-hang-up" style="width:${closeSize}px;height:${closeSize}px"/>
        </div>`
      );
      if (id) {
        // 传入id，则弹窗嵌入到此id所在DOM内
        $(`#${id}`).append(divDom);
      } else {
        // 无id，则弹窗嵌入到body内
        $("body").append(divDom);
      }
      // 应用自定义 HTML 属性（attrs），如 position/style 之外的 data-app="123"，作用于组件根 DOM
      // 与语音弹窗保持一致：创建时即应用，保证关闭重开后自定义属性仍生效
      if (mergedStyle && mergedStyle.attrs && typeof mergedStyle.attrs === "object") {
        divDom.attr(mergedStyle.attrs);
      }
      // 创建完成后统一走 _applyCssToDom 重新应用完整配置（位置/尺寸/字号/attrs 等），
      // 保证关闭重开后拿到的配置与实时 setStyle 完全一致；内嵌模式跳过位置（由容器决定）
      this.ui._applyCssToDom(divDom, "ump-sdk-video-out-dialog", mergedStyle, {
        skipPosition: !!id,
      });
      this.video.Dom = divDom;
      this.video.cid = data.value.cid;
      $(".ump-sdk-video-out-dialog-hang-up").click(() => {
        this.closeVideo(data, divDom);
      });
    }
    openVideoDialog(data, style) {
      switch (data.eventName) {
        // 呼出事件
        case "OnDialOutProceeding":
          this.createVideoDialogDom(data, style);
          break;
        // 呼出失败
        case "OnDialOutFailure":
          const tipDomFail = $(
            `#ump-sdk-video-out-dialog-${data.value.cid} .ump-sdk-video-out-dialog-tip`
          );
          tipDomFail.text(
            this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 振铃事件
        case "OnDialOutRinging":
          const tipDomRinging = $(
            `#ump-sdk-video-out-dialog-${data.value.cid} .ump-sdk-video-out-dialog-tip`
          );
          tipDomRinging.text(
            `${this.dict["Video_call"]}-` +
              this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 通话建立
        case "OnCallConnect":
          // 接通后的视频播放窗口（ump-sdk-video-box）与呼出弹窗共用同一套样式配置：
          // 合并 UIManager 中用户 setStyle 配置的 ump-sdk-video-out-dialog（默认值 + 覆盖）与传入的 style，
          // 保证视频框按与弹窗一致的样式（位置/尺寸/背景等）显示
          const vboxUiConfig = this.ui._getSingleConfig("ump-sdk-video-out-dialog");
          // 传入的 style 优先级最高，覆盖 UIManager 配置
          const vboxStyle = this.ui._mergeDeep(vboxUiConfig, style || {});
          // 计算定位：内嵌模式由容器决定，非内嵌模式根据 position/offsetX/offsetY 计算（与弹窗一致）
          const vboxPosCss = this.video.id
            ? { left: 0, top: 0, right: "auto", bottom: "auto", transform: "none", marginLeft: "0" }
            : this.ui._calcPosition(
                vboxStyle.position,
                vboxStyle.offsetX,
                vboxStyle.offsetY
              );
          const videoPlayerDom = $(
            `<div class="ump-sdk ump-sdk-video-box ${
              this.video.id ? "ump-sdk-communicate-dialog_embedded" : ""
            }"" style="left:${vboxPosCss.left || "auto"};top:${
              vboxPosCss.top || "auto"
            };right:${vboxPosCss.right || "auto"};bottom:${
              vboxPosCss.bottom || "auto"
            };transform:${vboxPosCss.transform || "none"};margin-left:${
              vboxPosCss.marginLeft || "0"
            };background:${vboxStyle.bgColor};border-color:${
              vboxStyle.borderColor
            };width:${vboxStyle.width};height:${vboxStyle.height}" id=${
              "ump-sdk-video-box-" + data.value.cid
            }>
                <div class="ump-sdk-video-player-continer" " id=${
                  "ump-sdk-video-player-" + data.value.cid
                }></div>
                <div class="ump-sdk-video-info-box">
                  <span class="ump-sdk-video-target">${
                    data.rsp == "3003" ? data.value.callee : data.value.caller
                  }</span>
                  <span class="ump-sdk-video-timeTip" id="${
                    "ump-sdk-video-timeTip-" + data.value.cid
                  }" data-time="0"></span>
                </div>
                <div class="ump-sdk-video-zoom-box" >
                  <span class="ump-sdk-video-zoomOut ${
                    this.video.id ? "ump-sdk-video-zoomOut-nest" : ""
                  }"" id=${"ump-sdk-video-zoomOut-" + data.value.cid}></span>
                  <span class="ump-sdk-video-zoomIn ${
                    this.video.id ? "ump-sdk-video-zoomIn-nest" : ""
                  }"" id=${"ump-sdk-video-zoomIn-" + data.value.cid}></span>
                </div>
                <span class="ump-sdk-video-close" style="${
                  this.video.id ? "display:none" : ""
                }" id=${"ump-sdk-video-close-" + data.value.cid}></span>
                <div class="ump-sdk-video-mute-box">
                  <span class="ump-sdk-video-mute" id=${
                    "ump-sdk-video-mute-" + data.value.cid
                  }></span>
                  <span class="ump-sdk-video-unMute" id=${
                    "ump-sdk-video-unMute-" + data.value.cid
                  }></span>
                </div>
                <div class="ump-sdk-video-volume" id=${
                  "ump-sdk-video-volume-" + data.value.cid
                }>
                  <div class="ump-sdk-video-volume-volume-range-box" data-show="0" id=${
                    "ump-sdk-video-volume-volume-range-box-" + data.value.cid
                  }>
                    <input onchange="document.getElementById('ump-sdk-video-volume-text').innerText=value" class="ump-sdk-video-range" value="50" type="range" min="0" max="100" id=${
                      "ump-sdk-video-volume-range-" + data.value.cid
                    }>
                    <span id="ump-sdk-video-volume-text">50</span>
                  </div>
                </div>
                <span class="ump-sdk-video-hanging-up" id=${
                  "ump-sdk-video-hanging-up-" + data.value.cid
                }></span>
             </div>`
          );
          if (this.video.id) {
            // 传入id，则弹窗嵌入到此id所在DOM内
            $(`#${this.video.id}`).append(videoPlayerDom);
          } else {
            // 无id，则弹窗嵌入到body内
            $("body").append(videoPlayerDom);
          }
          // 缓存视频播放窗口 DOM 引用，供 UIManager 在 setStyle 时实时刷新（_getSingleDom 优先取它）
          this.video.boxDom = videoPlayerDom;
          // 应用自定义 HTML 属性（attrs），与呼出弹窗一致，保证接通后的视频框也带相同自定义属性
          if (vboxStyle && vboxStyle.attrs && typeof vboxStyle.attrs === "object") {
            videoPlayerDom.attr(vboxStyle.attrs);
          }
          // 接通后的视频框也统一走 _applyCssToDom 重新应用完整配置，与呼出弹窗保持一致；
          // 内嵌模式跳过位置（由容器决定）
          this.ui._applyCssToDom(videoPlayerDom, "ump-sdk-video-out-dialog", vboxStyle, {
            skipPosition: !!this.video.id,
          });
          // 如果是嵌入模式，且 mode 不是 wssflow，则移动 canvas
          if (this.video.id && this.mode != "wssflow") {
            const containerSelector = `#${this.video.id}`;
            const targetContainer = `${containerSelector} .ump-sdk-communicate-dialog_embedded .ump-sdk-video-player-continer`;
            const maxDuration = 60000; // 最长等待 60 秒
            const interval = 100; // 每 100ms 检查一次
            const startTime = Date.now();
            let timer = null;

            const moveCanvas = () => {
              const $canvas = $(`${containerSelector} canvas`);
              const $target = $(targetContainer);

              if ($canvas.length && $target.length) {
                // 移动 canvas 到目标容器
                $target.append($canvas);

                // 可选：设置 canvas 样式（如绝对定位）
                $canvas.css({
                  width: "100% !important",
                  height: "100% !important",
                });

                console.log("✅ canvas 已成功移动到:", $target[0]);
                clearInterval(timer);
                return true;
              }
              return false;
            };

            // 立即尝试一次
            if (moveCanvas()) return;

            // 开始轮询
            timer = setInterval(() => {
              const elapsed = Date.now() - startTime;
              if (elapsed >= maxDuration) {
                console.warn(
                  `❌ 超时：60秒内未找到 canvas 或目标容器，停止重试`
                );
                clearInterval(timer);
                return;
              }

              if (moveCanvas()) {
                console.log(`🎯 canvas 移动成功，耗时: ${elapsed}ms`);
                clearInterval(timer);
              }
            }, interval);
          }
          const draggableInstance = this.draggable(
            "ump-sdk-video-box-" + data.value.cid
          );
          if (this.video.id) {
            draggableInstance.disableDragging();
            // disableDragging 会清空全部内联样式（style=""），重新应用样式配置，
            // 否则内嵌模式下刚设置的宽高等会被清除，导致关闭重开后样式丢失
            this.ui._applyCssToDom(
              videoPlayerDom,
              "ump-sdk-video-out-dialog",
              vboxStyle,
              { skipPosition: true }
            );
          }
          const playerDom = document.getElementById(
            `ump-sdk-video-player-${data.value.cid}`
          );
          const hangingUpDom = document.getElementById(
            `ump-sdk-video-out-dialog-${data.value.cid}`
          );
          try {
            this.player[`player${data.value.cid}`] = this.createYuvPlayer(
              data,
              playerDom
            );
          } catch (error) {
            console.log("MSP_Player", error);
          }
          this.video.data = data;
          this.video.cid = data.value.cid;
          // 建立通话直接移除右下角小卡片
          hangingUpDom && hangingUpDom.remove();
          $(".ump-sdk-video-close").click(() => {
            // 关闭视频呼叫
            this.closeVideo(
              data,
              document.getElementById(`ump-sdk-video-box-${data.value.cid}`)
            );
          });
          $(".ump-sdk-video-hanging-up").click(() => {
            // 挂断视频呼叫
            this.closeVideo(
              data,
              document.getElementById(`ump-sdk-video-box-${data.value.cid}`)
            );
          });
          $(".ump-sdk-video-mute").click(() => {
            // 静音
            const param = {
              cid: data.value.cid,
              callback: (res) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "视频通话静音操作" + JSON.stringify(res)
                    )
                  );
                }
              },
            };
            cloudICP.dispatch.device.muteMic(param);
            const unMuteDemo = document.getElementById(
              `ump-sdk-video-unMute-${data.value.cid}`
            );
            const MuteDemo = document.getElementById(
              `ump-sdk-video-mute-${data.value.cid}`
            );
            MuteDemo.style.display = "none";
            unMuteDemo.style.display = "block";
          });
          $(".ump-sdk-video-unMute").click(() => {
            // 取消静音
            const param = {
              cid: data.value.cid,
              callback: (res) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "视频通话取消静音操作" + JSON.stringify(res)
                    )
                  );
                }
              },
            };
            cloudICP.dispatch.device.unmuteMic(param);
            const unMuteDemo = document.getElementById(
              `ump-sdk-video-unMute-${data.value.cid}`
            );
            const MuteDemo = document.getElementById(
              `ump-sdk-video-mute-${data.value.cid}`
            );
            MuteDemo.style.display = "block";
            unMuteDemo.style.display = "none";
          });
          $(".ump-sdk-video-volume").click(() => {
            // 音量组件控制
            const volumeDom = document.getElementById(
              `ump-sdk-video-volume-volume-range-box-${data.value.cid}`
            );
            if (volumeDom && volumeDom.dataset.show === "1") {
              volumeDom.dataset.show = "0";
              volumeDom.style.display = "none";
            } else {
              volumeDom.dataset.show = "1";
              volumeDom.style.display = "block";
            }
          });
          $(".ump-sdk-video-range").click((e) => {
            e.stopPropagation();
          });
          $(".ump-sdk-video-range").mousedown((e) => {
            e.stopPropagation();
          });
          $(".ump-sdk-video-range").mouseup((e) => {
            // 音量调节
            e.stopPropagation();
            const param = {
              cid: data.value.cid,
              volume: $(`#ump-sdk-video-volume-range-${data.value.cid}`).val(),
              callback: (res) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("音量调节" + JSON.stringify(res))
                  );
                }
              },
            };
            cloudICP.dispatch.device.setVolume(param);
          });
          $(".ump-sdk-video-zoomIn").click(() => {
            // 全屏
            draggableInstance.disableDragging();
            var iWidth = document.body.clientWidth;
            var iHeight = document.body.clientHeight;
            console.log('视频点呼窗口，最大化后，width:height = ', iWidth, ':', iHeight);
            const zoomOut = document.getElementById(
              `ump-sdk-video-zoomOut-${data.value.cid}`
            );
            const zoomIn = document.getElementById(
              `ump-sdk-video-zoomIn-${data.value.cid}`
            );
            const box = document.getElementById(
              `ump-sdk-video-box-${data.value.cid}`
            );
            box.style.width = iWidth + "px";
            box.style.height = iHeight + "px";
            zoomOut.style.display = "block";
            zoomIn.style.display = "none";
            if (this.video.id) {
              // 传入id，则弹窗嵌入到此id所在DOM内
              box.style.position = "fixed";
              // box.style.top = '0';
              // box.style.left = '0';
              // box.style.right = 'unset';
              // box.style.bottom = 'unset';
              // box.style.transform = 'unset';
              $("body").append(box);
            }
            if (iWidth < 1920) {
              iWidth = 1920;
              iHeight = 1080;
              console.log('update width:height = ', iWidth, ':', iHeight);
            }
            if (this.player[`player${data.value.cid}`]) {
              this.player[`player${data.value.cid}`].changeVideResolution({
                width: parseInt(iWidth),
                height: parseInt(iHeight),
              });
            }
          });
          $(".ump-sdk-video-zoomOut").click(() => {
            // 退出全屏
            if (this.video.id) {
              draggableInstance.disableDragging();
            } else {
              draggableInstance.enableDragging();
            }
            const zoomOut = document.getElementById(
              `ump-sdk-video-zoomOut-${data.value.cid}`
            );
            const zoomIn = document.getElementById(
              `ump-sdk-video-zoomIn-${data.value.cid}`
            );
            const box = document.getElementById(
              `ump-sdk-video-box-${data.value.cid}`
            );
            if (!this.video.id) {
              box.style.width = style.width ? style.width : "800px";
              box.style.height = style.height ? style.height : "450px";
            } else {
              console.log("视频点呼传入的style", style);
            }

            zoomOut.style.display = "none";
            zoomIn.style.display = "block";
            let styleWidth = style.width ? style.width.replace("px", "") : "800";
            let styleHeight = style.height ? style.height.replace("px", "") : "450";
            if (this.video.id) {
              // 传入id，则弹窗嵌入到此id所在DOM内
              box.style.position = "relative";
              // box.style.top = '50%';
              // box.style.left = '50%';
              // box.style.right = 'unset';
              // box.style.bottom = 'unset';
              // box.style.transform = 'translate(-50%,-50%)';
              $(`#${this.video.id}`).append(box);
            }
            var iWidth = parseInt(styleWidth); //clientWidth
            var iHeight = parseInt(styleHeight); //clientHeight
            console.log('视频点呼窗口，退出最大化后，width:height = ', iWidth, ':', iHeight);
            if (iWidth < 800) {
              iWidth = 800;
              iHeight = 450;
              console.log('update width:height = ', iWidth, ':', iHeight);
            }
            if (this.player[`player${data.value.cid}`]) {
              this.player[`player${data.value.cid}`].changeVideResolution({
                width: iWidth,
                height: iHeight,
              });
            }
          });
          const videoTimer = setInterval(() => {
            // 通话计时
            const tipDom = $(`.ump-sdk-video-timeTip`);
            const timeNum = Number(tipDom.attr("data-time")) + 1;
            tipDom.attr("data-time", timeNum);
            tipDom.text(`${UMPSDK.timeHandler(timeNum)}`);
          }, 1000);
          const obj = {
            cid: data.value.cid,
            timer: videoTimer,
          };
          let styleWidth = style.width ? style.width.replace("px", "") : "800";
          let styleHeight = style.width ? style.height.replace("px", "") : "450";
          var iWidth = parseInt(styleWidth); //clientWidth
          var iHeight = parseInt(styleHeight); //clientHeight
          console.log('OnCallConnect width:height = ', iWidth, ':', iHeight);
          if (iWidth < 800) {
            iWidth = 800;
            iHeight = 450;
            console.log('update width:height = ', iWidth, ':', iHeight);
          }
          this.timer.videoTimer.push(obj);
          if (this.player[`player${data.value.cid}`]) {
            this.player[`player${data.value.cid}`].changeVideResolution({
              width: iWidth,
              height: iHeight,
            });
          }
          break;
      }
    }
    closeVideo(data, el) {
      this.video.id = ""; // 重置id
      this.video.boxDom = null; // 清除接通后的视频框引用，避免 setStyle 刷新到已移除的 DOM
      // 主动关闭、挂断视频
      this.clearTimerHandler("videoTimer", data.value.cid);
      this.timer.isCalling = false;
      el.remove();
      cloudICP.dispatch.video.release({
        cid: data.value.cid,
        callback: (rsp) => {
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat("视频主动挂断" + JSON.stringify(rsp))
            );
          }
          if (this.player[`player${data.value.cid}`]) {
            this.player[`player${data.value.cid}`].stop();
            this.player[`player${data.value.cid}`] = null;
            delete this.player[`player${data.value.cid}`];
          }
        },
      });
    }
    // 外部调用，移除视频通话组件
    reMoveMoniterCallDom() {
      this.closeVideo(
        this.video.data,
        document.getElementById(`ump-sdk-video-box-${this.video.cid}`)
      );
    }
    // 视频监控
    initMonitorHandler() {
      this.monitor.queryvideoinfo = (cid) => {
        const param = {
          cid: cid,
          callback: (data) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询视频信息" + JSON.stringify(data))
              );
            }
          },
        };
        cloudICP.dispatch.video.queryVideoInfo(param);
      };
      this.monitor.ptzctrlCamera = (target) => {
        const param = {
          to: target.to,
          act: target.act,
          value:target.value,
          body: target.body,
          callback: (data) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("PTZ操作" + JSON.stringify(data))
              );
            }
          },
        };
        cloudICP.dispatch.video.ptzctrlCamera(param);
      };
      this.monitor.dial = (
        target,
        fmt,
        mute,
        confirm,
        camera,
        style,
        id = undefined
      ) => {
        if (this.mode === "explore_more" && !id)
          return this.showMessage("playerContainerID is invalid", "error");
        const closeMonitorHandler = (cid, dialogDom) => {
          this.clearTimerHandler("monitorTimer", cid);
          delete this.dispatchArr[cid];
          dialogDom.remove();
          // 从 UIManager 注销该监控实例（索引立即释放，下次创建可复用）
          const idMapItem = this.idMap.find((item) => item.cid === cid);
          if (idMapItem && idMapItem.monitorIndex !== undefined) {
            this.ui._unregisterInstance("ump-sdk-monitor-out-dialog", idMapItem.monitorIndex);
          }
          this.idMap = this.idMap.filter((item) => item.cid !== cid);
          cloudICP.dispatch.video.release({
            cid,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("监控主动挂断" + JSON.stringify(rsp))
                );
              }
              if (this.player[`player${cid}`]) {
                this.player[`player${cid}`].stop();
                this.player[`player${cid}`] = null;
                delete this.player[`player${cid}`];
              }
            },
          });
        };
        const toClose = this.idMap.find(
          (entry) => entry.id === id && entry.target !== target
        );
        const alreadyOpen = this.idMap.find(
          (entry) => entry.id === id && entry.target === target
        );
        if (alreadyOpen) {
          this.showMessage("camera_monitoring_turned_on", "warning");
          return;
        }
        if (toClose && toClose.dialogDom) {
          closeMonitorHandler(toClose.cid, toClose.dialogDom);
        }
        this.idMap = this.idMap.filter((entry) => entry.id !== id);
        this.idMap.push({
          target,
          id: id || "",
        });
        const monitorDialog = document.getElementsByClassName(
          `ump-sdk-monitor-out-dialog-src-${target}`
        );
        if (monitorDialog.length) {
          this.showMessage("camera_monitoring_turned_on", "warning");
          return;
        }
        if (!target) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        const param = {
          to: target,
          monitorParam: {
            fmt: fmt || "4K",
            mute: mute || "0",
            confirm: confirm || "0",
            camera: camera || "0",
            mode: this.mode === "explore_more" ? undefined : "wssflow",
            width: 800,
            height: 450,
            videooffer: "3",
            videoResizeMode: 0,
          },
          playerContainerID: id,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("发起视频监控" + JSON.stringify(rsp))
              );
            }
            this.cardStyle.monitorStyle = style ? style : "";
          },
        };
        cloudICP.dispatch.video.monitorVideo(param);
      };
      this.monitor.dialCloseAll = (cidStr = "") => {
        if (this.idMap.length === 0) {
          this.showMessage("No_video_surveillance_open", "warning");
          return;
        }

        const cidSet = new Set(
          cidStr
            .split(",")
            .map((cid) => cid.trim())
            .filter((cid) => cid)
        );

        if (cidSet.size > 0) {
          const allCidsInMap = this.idMap.map((item) => item.cid);
          const invalidCids = [...cidSet].filter(
            (cid) => !allCidsInMap.includes(cid)
          );

          if (invalidCids.length > 0) {
            this.showMessage("incoming_cid_does_not_exist", "warning");
            return;
          }
        }

        const idMapCopy = [...this.idMap];

        idMapCopy.forEach((item) => {
          const shouldClose = cidSet.size === 0 || cidSet.has(item.cid);
          if (!shouldClose) return;

          if (item.cid && item.dialogDom) {
            this.clearTimerHandler("monitorTimer", item.cid);
            delete this.dispatchArr[item.cid];
            item.dialogDom.remove();
            // 从 UIManager 注销该监控实例（索引立即释放，下次创建可复用）
            if (item.monitorIndex !== undefined) {
              this.ui._unregisterInstance("ump-sdk-monitor-out-dialog", item.monitorIndex);
            }

            cloudICP.dispatch.video.release({
              cid: item.cid,
              callback: (rsp) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("监控关闭：" + JSON.stringify(rsp))
                  );
                }
                const playerKey = `player${item.cid}`;
                if (this.player[playerKey]) {
                  this.player[playerKey].stop();
                  this.player[playerKey] = null;
                  delete this.player[playerKey];
                }
              },
            });
          }
        });
        this.idMap = this.idMap.filter(
          (item) => cidSet.size > 0 && !cidSet.has(item.cid)
        );
      };
      /**
       * 创建可切换的宫格布局（专用于视频监控）
       * @param {Object} options
       * @param {number} options.count - 4 | 6 | 9
       * @param {string} [options.containerId]
       * @returns {{
      *   itemIds: string[],
      *   switchCount: (count:number)=>string[],
      *   destroy: ()=>void
      * }}
      */
      this.monitor.createGridLayout = (options) => {
      let that = this;
      const existingItems = new Map();
      const { count, containerId } = options;
      if (![4, 6, 9].includes(count)) {
        throw new Error('count 仅支持 4 / 6 / 9');
      }

      const uid = Date.now();
      const gridId = `ump_grid_${uid}`;
      const modalId = `imp_grid_modal_${uid}`;

      const columnMap = { 4: 2, 6: 3, 9: 3 };
      let currentCount = count;

      const $grid = $('<div></div>')
        .attr('id', gridId)
        .addClass('ump-grid-layout');

      let $root;

      if (containerId && $('#' + containerId).length) {
        $root = $('#' + containerId);
        $root.css({ position: 'relative' }).empty().append($grid);
        $grid.css({
          width: '100%',
          height: '100%',
          display: 'grid',
          gap: '12px'
        });
      } else {
        $root = $(`
                <div id="${modalId}" class="ump-grid-modal">
                  <div class="ump-grid-modal-content"></div>
                </div>
              `).css({
          position: 'fixed',
          inset: 0,
          background: 'rgba(0,0,0,0.6)',
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        });

        const $content = $root.find('.ump-grid-modal-content').css({
          display: 'grid',
          gap: '12px',
          padding: '12px',
          background: '#1e1e1e',
          borderRadius: '8px'
        });

        $content.append($grid);
        $('body').append($root);

        $root.on('click', e => {
          if (e.target === $root[0]) {
            cleanupAllMonitors();
            $root.remove();
          }
        });
      }

      function cleanupMonitorByContainerId(containerId) {
        const entryIndex = that.idMap.findIndex(entry => entry.id === containerId);
        if (entryIndex === -1) return;

        const entry = that.idMap[entryIndex];
        if (!entry.cid) {
          // 没有cid，直接移除
          that.idMap.splice(entryIndex, 1);
          return;
        }

        const cid = entry.cid;

        // 清理定时器和调度
        that.clearTimerHandler("monitorTimer", cid);
        delete that.dispatchArr[cid];

        // 释放视频流
        cloudICP.dispatch.video.release({
          cid: cid,
          callback: (rsp) => {
            if (that.logCallback) {
              that.logCallback(
                UMPSDK.logInfoFormat("宫格切换/销毁：监控主动挂断 " + JSON.stringify(rsp))
              );
            }
            const playerKey = `player${cid}`;
            if (that.player[playerKey]) {
              that.player[playerKey].stop();
              that.player[playerKey] = null;
              delete that.player[playerKey];
            }
          }
        });

        // 从 idMap 移除
        that.idMap.splice(entryIndex, 1);
      }

      function cleanupAllMonitors() {
        const allItemIds = Array.from(existingItems.keys());
        for (const itemId of allItemIds) {
          cleanupMonitorByContainerId(itemId);
        }
      }

      function render(count) {
        currentCount = count;
        const cols = columnMap[count];
        const newItemIds = [];

        $grid.css({
          gridTemplateColumns: `repeat(${cols}, 1fr)`
        });

        for (let i = 0; i < count; i++) {
          const itemId = `${gridId}_item_${i}`;
          newItemIds.push(itemId);

          if (existingItems.has(itemId)) {
            const $item = existingItems.get(itemId);
            if (!$item.parent().length) {
              $grid.append($item);
            }
          } else {
            const $item = $('<div></div>')
              .attr('id', itemId)
              .addClass('ump-grid-item')
              .css({
                width: '100%',
                aspectRatio: '48 / 27',
                background: 'gray',
                borderRadius: '6px',
                overflow: 'hidden',
                position: 'relative'
              });
            existingItems.set(itemId, $item);
            $grid.append($item);
          }
        }

        const allExistingIds = Array.from(existingItems.keys());
        for (const itemId of allExistingIds) {
          const index = parseInt(itemId.split('_').pop(), 10);
          if (index >= count) {
            cleanupMonitorByContainerId(itemId);

            const $item = existingItems.get(itemId);
            $item.remove();
            existingItems.delete(itemId);
          }
        }

        if (!containerId) {
          const unitW = 240, unitH = 135;
          const rows = Math.ceil(count / cols);
          $grid.css({
            width: cols * unitW + (cols - 1) * 12,
            height: rows * unitH + (rows - 1) * 12
          });
        }

        that.logCallback?.(
          UMPSDK.logInfoFormat("宫格视频监控" + JSON.stringify(newItemIds))
        );
        return newItemIds;
      }

      const itemIds = render(count);

      return {
        itemIds,
        switchCount(newCount) {
          if (![4, 6, 9].includes(newCount)) return [];
          return render(newCount);
        },
        destroy() {
          // 清理所有监控
          cleanupAllMonitors();
          // 清理 DOM
          existingItems.clear();
          if (containerId) {
            $grid.remove();
          } else {
            const $modal = $('#' + modalId);
            if ($modal.length) {
              $modal.off('click'); // 解绑事件
              $modal.remove();
            }
          }
        }
      };
      };
    }
    createPTZDom(cid) {
        // 多实例组件：注册到 UIManager 并获取合并后的配置
        // PTZ 面板与监控弹窗关联，但独立配置
        const ptzIndex = this.ui._registerInstance("ptz-wrap", cid, null);
        const ptzConfig = this.ui._getMultiConfig("ptz-wrap", ptzIndex);
        // 从配置读取速度范围/默认值/变焦默认值/进度条高度
        const speedMin = ptzConfig.speedMin;
        const speedMax = ptzConfig.speedMax;
        const speedDefault = ptzConfig.speedDefault;
        const zoomLevelDefault = ptzConfig.zoomLevelDefault;
        const zoomTrackFillHeight = ptzConfig.zoomTrackFillHeight;

        const ptzDom = $(`
          <div class="ptz-control-wrap" id="ptz-wrap-${cid}" data-ui-index="${ptzIndex}" data-ui-id="ptz-wrap[${ptzIndex}]" style="display:none">
            <!-- 圆形转盘 -->
            <div class="ptz-dial-container">
              <div class="ptz-dial" id="ptz-dial-${cid}">
                <div class="ptz-dial-ring"></div>
                <div class="ptz-dir-grid">
                  <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="up_left"    data-dir="up_left"    title="${this.dict["PTZ_UpLeft"]}"><span class="ptz-arrow" style="transform:rotate(225deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="tilt_up"    data-dir="up"         title="${this.dict["PTZ_Up"]}"><span class="ptz-arrow" style="transform:rotate(270deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="up_right"   data-dir="up_right"   title="${this.dict["PTZ_UpRight"]}"><span class="ptz-arrow" style="transform:rotate(315deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="pan_left"   data-dir="left"       title="${this.dict["PTZ_Left"]}"><span class="ptz-arrow" style="transform:rotate(180deg)">▶</span></button>
                  <button class="ptz-btn ptz-center-btn" id="ptz-center-${cid}"          title="${this.dict["PTZ_Stop"]}"><div class="ptz-center-dot"></div></button>
                  <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="pan_right"  data-dir="right"      title="${this.dict["PTZ_Right"]}"><span class="ptz-arrow" style="transform:rotate(0deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="down_left"  data-dir="down_left"  title="${this.dict["PTZ_DownLeft"]}"><span class="ptz-arrow" style="transform:rotate(135deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="tilt_down"  data-dir="down"       title="${this.dict["PTZ_Down"]}"><span class="ptz-arrow" style="transform:rotate(90deg)">▶</span></button>
                  <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="down_right" data-dir="down_right" title="${this.dict["PTZ_DownRight"]}"><span class="ptz-arrow" style="transform:rotate(45deg)">▶</span></button>
                </div>
              </div>
              <!-- 速度滑块 -->
              <div class="ptz-speed-wrap">
                <span class="ptz-speed-label">${this.dict["PTZ_Speed"]}</span>
                <input class="ptz-speed-slider" id="ptz-speed-${cid}" type="range" min="${speedMin}" max="${speedMax}" value="${speedDefault}"/>
                <span class="ptz-speed-val" id="ptz-speed-val-${cid}">${speedDefault}</span>
              </div>
            </div>
            <!-- 变焦 -->
            <div class="ptz-zoom-wrap">
              <button class="ptz-btn ptz-zoom-btn" data-cmd="zoom_in"  data-dir="zoom_in"  title="${this.dict["PTZ_ZoomIn"]}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                  <line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>
                </svg>
              </button>
              <div class="ptz-zoom-track">
                <div class="ptz-zoom-track-fill" id="ptz-zoom-fill-${cid}" style="height:${zoomTrackFillHeight}"></div>
              </div>
              <button class="ptz-btn ptz-zoom-btn" data-cmd="zoom_out" data-dir="zoom_out" title="${this.dict["PTZ_ZoomOut"]}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                  <line x1="8" y1="11" x2="14" y2="11"/>
                </svg>
              </button>
            </div>
          </div>
        `);
        // 更新 UIManager 中实例的 DOM 引用
        const ptzInstance = this.ui._findInstance("ptz-wrap", ptzIndex);
        if (ptzInstance) {
          ptzInstance.dom = ptzDom;
          // 真实场景下 ptz-wrap 是 .ump-sdk-monitor-card 内部绝对定位子元素，
          // 位置由 CSS（.ptz-control-wrap { position:absolute; bottom:52px; left:50% }）决定，
          // 跳过 position/offsetX/offsetY，仅应用 width/height/bgColor/borderColor/attrs 等
          ptzInstance.skipPosition = true;
        }
        // 创建完成后统一走 _applyCssToDom 应用完整配置（尺寸/外观/attrs 等，跳过位置），
        // 与其他组件创建路径保持一致；事后 setStyle 走的是同一条路径，行为完全对等
        this.ui._applyCssToDom(ptzDom, `ptz-wrap[${ptzIndex}]`, ptzConfig, { skipPosition: true });
        return ptzDom;
      }

      bindPTZEvents(dom, cid, callee) {
        // zoomLevel 初始值从 UIManager 配置读取（默认 50）
        const ptzIdx = dom.find("#ptz-wrap-" + cid).attr("data-ui-index");
        let zoomLevelInit = 50;
        if (ptzIdx !== undefined) {
          const cfg = this.ui._getMultiConfig("ptz-wrap", parseInt(ptzIdx, 10));
          zoomLevelInit = cfg.zoomLevelDefault;
        }
        this.ptzInstances[cid] = { isPressed: false, zoomLevel: zoomLevelInit };
      
        const ptzBtnDom  = dom.find(`#ump-sdk-monitor-out-dialog-ptz-${cid}`);
        const ptzWrapDom = dom.find(`#ptz-wrap-${cid}`);
      
        // ── 鼠标进入/离开整个监控卡片，控制 PTZ 按钮的显隐 ──
        dom.on('mouseenter.ptz', () => {
          ptzBtnDom.stop(true).fadeIn(150);
        });
      
        dom.on('mouseleave.ptz', () => {
          // 如果有按键正在按压中，不隐藏
          if (this.ptzInstances[cid]?.isPressed) return;
          ptzBtnDom.stop(true).fadeOut(150);
          // 顺带收起浮层面板
          ptzWrapDom.stop(true).fadeOut(150);
          ptzBtnDom.removeClass('ptz-toggle-active');
        });
      
        // ── 点击底栏 PTZ 按钮，展开/收起浮层面板 ──
        ptzBtnDom.on('click', () => {
          const isVisible = ptzWrapDom.is(':visible');
          ptzWrapDom.stop(true).fadeToggle(200);
          ptzBtnDom.toggleClass('ptz-toggle-active', !isVisible);
        });
      
        // ── 速度滑块同步 ──
        dom.find(`#ptz-speed-${cid}`).on('input', (e) => {
          dom.find(`#ptz-speed-val-${cid}`).text(e.target.value);
        });
      
        const getSpeed  = () => parseInt(dom.find(`#ptz-speed-${cid}`).val(), 10);
        const setStatus = (text) => dom.find(`#ptz-status-${cid}`).text(text);
        const allBtns   = dom.find('.ptz-dir-btn, .ptz-zoom-btn');
      
        const dirLabel = {
          up:'向上', down:'向下', left:'向左', right:'向右',
          up_left:'左上', up_right:'右上', down_left:'左下', down_right:'右下',
          zoom_in:'放大', zoom_out:'缩小',
        };
      
        // ── 开始运动 ──
        const startMove = (cmd, dir) => {
          const state = this.ptzInstances[cid];
          if (state.isPressed) return;
          state.isPressed = true;
          allBtns.not(`[data-dir="${dir}"]`).prop('disabled', true);
          setStatus(dirLabel[dir] || dir);
          const execute = () => this._ptzSendCommand(cid, callee, cmd, getSpeed());
          execute();
          this.ptzPressTimers[cid] = setInterval(execute, 200);
        };
      
        // ── 停止运动 ──
        const stopMove = () => {
          const state = this.ptzInstances[cid];
          if (!state?.isPressed) return;
          state.isPressed = false;
          clearInterval(this.ptzPressTimers[cid]);
          delete this.ptzPressTimers[cid];
          allBtns.prop('disabled', false);
          this._ptzStopCommand(cid, callee);
          setStatus('就绪');
        };
      
        // ── 方向 & 变焦：按下/松开 ──
        allBtns.on('mousedown touchstart', (e) => {
          e.preventDefault();
          const btn = $(e.currentTarget);
          startMove(btn.data('cmd'), btn.data('dir'));
        });
      
        $(document).on(`mouseup.ptz-${cid} touchend.ptz-${cid}`, stopMove);
      
        // ── 中心停止键 ──
        dom.find(`#ptz-center-${cid}`).on('click', stopMove);
      
        // ── 变焦轨道视觉反馈 ──
        let zoomFillTimer = null;
        // zoom_in
        dom.find(`[data-dir="zoom_in"]`).on('mousedown touchstart', () => {
            zoomFillTimer = setInterval(() => {
            const state = this.ptzInstances[cid];
            if (!state) return;
            state.zoomLevel = Math.min(100, state.zoomLevel + 3);
            dom.find(`#ptz-zoom-fill-${cid}`).css('width', state.zoomLevel + '%');  // height → width
            }, 200);
        }).on('mouseup touchend', () => clearInterval(zoomFillTimer));
        
        // zoom_out
        dom.find(`[data-dir="zoom_out"]`).on('mousedown touchstart', () => {
            zoomFillTimer = setInterval(() => {
            const state = this.ptzInstances[cid];
            if (!state) return;
            state.zoomLevel = Math.max(0, state.zoomLevel - 3);
            dom.find(`#ptz-zoom-fill-${cid}`).css('width', state.zoomLevel + '%');  // height → width
            }, 200);
        }).on('mouseup touchend', () => clearInterval(zoomFillTimer));
      }
      // ─────────────────────────────────────────
        //  PTZ 命令码转换
        // ─────────────────────────────────────────
        _ptzCmdToCode(cmd) {
            const PTZ_CMD_MAP = {
            'tilt_up'   : '1',   // 向上移动
            'tilt_down' : '2',   // 向下移动
            'pan_left'  : '3',   // 向左移动
            'pan_right' : '4',   // 向右移动
            'zoom_in'   : '5',   // 调焦(+)
            'zoom_out'  : '6',   // 调焦(-)
            'up_left'   : '11',  // 向左上移动
            'down_left' : '12',  // 向左下移动
            'up_right'  : '13',  // 向右上移动
            'down_right': '14',  // 向右下移动
            'stop'      : '15',  // 云台停止
            };
        
            const code = PTZ_CMD_MAP[cmd];
            if (code === undefined) {
            console.warn(`[PTZ] 未知命令: ${cmd}`);
            return null;
            }
            return code;
        }
      _ptzSendCommand(cid, callee, cmd, speed) {
        const cmdCode = this._ptzCmdToCode(cmd);  // ← 转换命令码
        const param = {
            to: callee,
            act: cmdCode,
            value:String(speed),
            body: "",
            callback: (data) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("PTZ操作" + JSON.stringify(data))
                );
              }
            },
          };
          cloudICP.dispatch.video.ptzctrlCamera(param);
      }
      _ptzStopCommand(cid, callee) {
        const param = {
            to: callee,
            act: "15",
            value: "5",
            body: "",
            callback: (data) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("PTZ操作" + JSON.stringify(data))
                );
              }
            },
          };
          cloudICP.dispatch.video.ptzctrlCamera(param);
      }
      destroyPTZ(cid) {
        clearInterval(this.ptzPressTimers[cid]);
        delete this.ptzPressTimers[cid];
        delete this.ptzInstances[cid];
        $(document).off(`mouseup.ptz-${cid} touchend.ptz-${cid}`);
        // 从 UIManager 注销对应的 ptz-wrap 实例（索引立即释放，下次创建可复用）
        const ptzDom = document.getElementById(`ptz-wrap-${cid}`);
        if (ptzDom) {
          const ptzIdx = ptzDom.getAttribute("data-ui-index");
          if (ptzIdx !== null) {
            this.ui._unregisterInstance("ptz-wrap", parseInt(ptzIdx, 10));
          }
        }
      }
    createMonitorDialogDom(data, style) {
      setTimeout(()=>{
        const id = this.idMap.find((v) => v.target == data.value.callee).id || "";
        if(id){
          const elementDiv = document.getElementById(id);
          if(!elementDiv) return
        }
        const item = this.idMap.find((v) => v.target === data.value.callee);
        const callee =
          data.value.calltype === "dispatch" ? data.value.src : data.value.callee;

        // 多实例组件：注册到 UIManager 并获取合并后的配置
        // 注册会分配新索引（不回收），配置优先级：业务 style > setStyle 预设/覆盖 > 默认值
        const monitorIndex = this.ui._registerInstance("ump-sdk-monitor-out-dialog", callee, null);
        const uiConfig = this.ui._getMultiConfig("ump-sdk-monitor-out-dialog", monitorIndex);
        const mergedStyle = this.ui._mergeDeep(uiConfig, style || {});

        // 内嵌模式（传入容器 id）且用户未显式设置宽高时，默认铺满容器（100%）
        if (id) {
          const preset = (this.ui.multiPresets["ump-sdk-monitor-out-dialog"] || {})[monitorIndex] || {};
          const inst = this.ui._findInstance("ump-sdk-monitor-out-dialog", monitorIndex);
          const overrides = inst ? inst.overrides : {};
          const explicit = this.ui._mergeDeep(this.ui._mergeDeep(preset, overrides), style || {});
          if (explicit.width === undefined) mergedStyle.width = "100%";
          if (explicit.height === undefined) mergedStyle.height = "100%";
        }

        // 内嵌模式（传 id）时，位置由容器决定
        let posCss;
        if (id) {
          posCss = { left: style.posX, top: style.posY };
        } else {
          posCss = this.ui._calcPosition(
            mergedStyle.position,
            mergedStyle.offsetX,
            mergedStyle.offsetY
          );
        }

        const { tipFontSize } = UMPSDK.getScaledSizes(id, {
          tipFontSize: mergedStyle.tipFontSize,
        });
        const divDom = $(`
        <div class="ump-sdk ump-sdk-monitor-card ump-sdk-monitor-out-dialog ump-sdk-monitor-out-dialog-src-${callee} ${
          id ? "ump-sdk-monitor-card_embedded" : ""
        }" style="left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};width:${
          mergedStyle.width
        };height:${mergedStyle.height};background:${mergedStyle.bgColor};border-color:${mergedStyle.borderColor}" src="${callee}" data-cid=${
          data.value.cid
        } id="${"ump-sdk-monitor-out-dialog-" + data.value.cid}" data-ui-id="ump-sdk-monitor-out-dialog[${monitorIndex}]">
        <div class="ump-sdk-monitor-player" id=${
          "ump-sdk-monitor-player-" + data.value.cid
        }></div>
        <div class="ump-sdk-monitor-status">
          <div class="ump-sdk-monitor-out-dialog-tip" style="font-size: ${tipFontSize}px">${
          this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
        }</div>
        </div>
        <div class="ump-sdk-monitor-info">
          <div class="ump-sdk-monitor-out-dialog-title">
          <div class="ump-sdk-monitor-out-dialog-title-username" data-time="0">${callee}</div>
          <div class="ump-sdk-monitor-out-dialog-title-tool">
            <div class="ump-sdk-monitor-out-dialog-title-tool-full" id="ump-sdk-monitor-out-dialog-title-tool-full-${
              data.value.cid
            }" data-i18n-title="Full_Screen" title="${this.dict["Full_Screen"]}"></div>
            <div class="ump-sdk-monitor-out-dialog-title-tool-not-full" id="ump-sdk-monitor-out-dialog-title-tool-not-full-${
              data.value.cid
            }" data-i18n-title="Exit_Full_Screen" title="${this.dict["Exit_Full_Screen"]}"></div>
            <div class="ump-sdk-monitor-out-dialog-title-tool-close" style="${
              id ? "display:none" : ""
            }" id="ump-sdk-monitor-out-dialog-title-tool-close-${
          data.value.cid
        }" data-i18n-title="Close" title="${this.dict["Close"]}"></div>
          </div>
          </div>
          <div class="ump-sdk-monitor-out-dialog-bottom">
          <div class="ump-sdk-monitor-out-dialog-bottom-left">
            <div class="ump-sdk-monitor-out-dialog-mute" id="ump-sdk-monitor-out-dialog-mute-${
              data.value.cid
            }" data-i18n-title="Mute" title="${this.dict["Mute"]}"></div>
            <div class="ump-sdk-monitor-out-dialog-unmute" id="ump-sdk-monitor-out-dialog-unmute-${
              data.value.cid
            }" data-i18n-title="Unmute" title="${this.dict["Unmute"]}"></div>
            <div class="ump-sdk-monitor-out-dialog-dispatch" id="ump-sdk-monitor-out-dialog-dispatch-${
              data.value.cid
            }" data-i18n-title="Distribute" title="${this.dict["Distribute"]}"></div>
            <div class="ump-sdk-monitor-out-dialog-ptz"
            id="ump-sdk-monitor-out-dialog-ptz-${data.value.cid}"
            title="${this.dict["PTZ_Control"]}"
            style="display:none">
            </div>
          </div>
          <div class="ump-sdk-monitor-out-dialog-bottom-right">
            <div class="ump-sdk-monitor-out-dialog-hang-up" id="ump-sdk-monitor-out-dialog-hang-up-${
              data.value.cid
            }" data-i18n-title="Hang_Up" title="${this.dict["Hang_Up"]}"></div>
          </div>
          <ul class="ump-sdk-monitor-out-dialog-dispatch-container" data-show="0"></ul>
          </div>
        </div>
        </div>
      `);
        // 更新 UIManager 中实例的 DOM 引用（注册时传 null，现在补上）
        const instance = this.ui._findInstance("ump-sdk-monitor-out-dialog", monitorIndex);
        if (instance) {
          instance.dom = divDom;
          // 记录内嵌状态：内嵌（传入容器 id）时位置由容器决定，实时 setStyle 需与创建一致跳过位置
          instance.skipPosition = !!id;
        }
        if (item) {
          item.cid = data.value.cid;
          item.dialogDom = divDom;
          item.monitorIndex = monitorIndex; // 存储索引，关闭时用于注销
        }
        if (id) {
          // 传入id，则弹窗嵌入到此id所在DOM内
          $(`#${id}`).append(divDom);
        } else {
          // 无id，则弹窗嵌入到body内
          $("body").append(divDom);
        }
        // 创建完成后统一走 _applyCssToDom 重新应用完整配置（位置/尺寸/attrs 等），
        // 保证关闭重开后拿到的配置与实时 setStyle 完全一致；内嵌模式跳过位置（由容器决定）
        this.ui._applyCssToDom(
          divDom,
          "ump-sdk-monitor-out-dialog[" + monitorIndex + "]",
          mergedStyle,
          { skipPosition: !!id }
        );
        // 如果是嵌入模式，且 mode 不是 wssflow，则移动 canvas
        if (id && this.mode != "wssflow") {
          const containerSelector = `#${id}`;
          const targetContainer = `${containerSelector} .ump-sdk-monitor-card_embedded .ump-sdk-monitor-player`;
          const maxDuration = 60000; // 最长等待 60 秒
          const interval = 100; // 每 100ms 检查一次
          const startTime = Date.now();
          let timer = null;
  
          const moveCanvas = () => {
            const $canvas = $(`${containerSelector} canvas`);
            const $target = $(targetContainer);
  
            if ($canvas.length && $target.length) {
              // 移动 canvas 到目标容器
              $target.append($canvas);
  
              // 可选：设置 canvas 样式（如绝对定位）
              $canvas.css({
                width: "100% !important",
                height: "100% !important",
              });
  
              console.log("✅ canvas 已成功移动到:", $target[0]);
              clearInterval(timer);
              return true;
            }
            return false;
          };
  
          // 立即尝试一次
          if (moveCanvas()) return;
  
          // 开始轮询
          timer = setInterval(() => {
            const elapsed = Date.now() - startTime;
            if (elapsed >= maxDuration) {
              console.warn(`❌ 超时：60秒内未找到 canvas 或目标容器，停止重试`);
              clearInterval(timer);
              return;
            }
  
            if (moveCanvas()) {
              console.log(`🎯 canvas 移动成功，耗时: ${elapsed}ms`);
              clearInterval(timer);
            }
          }, interval);
        }
        // 初始化拖拽
        
        const draggableInstance = this.draggable(
          "ump-sdk-monitor-out-dialog-" + data.value.cid
        );
        console.log(draggableInstance,"ump-sdk-monitor-out-dialog-" + data.value.cid)
        if (id) {
          // 传入id，则弹窗禁用拖拽功能
          draggableInstance.disableDragging();
          // disableDragging 会清空全部内联样式（style=""），重新应用样式配置，
          // 否则内嵌模式下刚设置的宽高等会被清除，导致关闭重开后样式丢失
          this.ui._applyCssToDom(
            divDom,
            "ump-sdk-monitor-out-dialog[" + monitorIndex + "]",
            mergedStyle,
            { skipPosition: true }
          );
        }

        // ── 挂载 PTZ 云台控制 ──────────────────────
        const ptzDom = this.createPTZDom(data.value.cid);
        this.bindPTZEvents(ptzDom, data.value.cid, callee);
        divDom.find('.ump-sdk-monitor-player').after(ptzDom);
// ───────────────────────────────────────────
        // 初始化分发对象
        this.dispatchArr[`cid-${data.value.cid}`] = [];
        // 关闭弹窗
        const closeMonitorHandler = (cid, dialogDom) => {
            this.destroyPTZ(cid);          // ← 新增：销毁 PTZ
            this.clearTimerHandler("monitorTimer", cid);
            delete this.dispatchArr[cid];
            dialogDom.remove();
          // 从 UIManager 注销该监控实例（索引立即释放，下次创建可复用）
          const closeIdMapItem = this.idMap.find((item) => item.cid === cid);
          if (closeIdMapItem && closeIdMapItem.monitorIndex !== undefined) {
            this.ui._unregisterInstance("ump-sdk-monitor-out-dialog", closeIdMapItem.monitorIndex);
          }
          this.idMap = this.idMap.filter((item) => item.cid !== cid);
          cloudICP.dispatch.video.release({
            cid,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("监控主动挂断" + JSON.stringify(rsp))
                );
              }
              if (this.player[`player${cid}`]) {
                this.player[`player${cid}`].stop();
                this.player[`player${cid}`] = null;
                delete this.player[`player${cid}`];
              }
            },
          });
        };
        $(`#ump-sdk-monitor-out-dialog-hang-up-${data.value.cid}`).click(() => {
          closeMonitorHandler(data.value.cid, divDom);
        });
        $(`#ump-sdk-monitor-out-dialog-title-tool-close-${data.value.cid}`).click(
          () => {
            closeMonitorHandler(data.value.cid, divDom);
          }
        );
        // 全屏
        $(`#ump-sdk-monitor-out-dialog-title-tool-full-${data.value.cid}`).click(
          () => {
            window.compMaxZoomIn = true;
            const monitorCardDom = $(
              `#ump-sdk-monitor-out-dialog-${data.value.cid}`
            );
            const fullDom = $(
              `#ump-sdk-monitor-out-dialog-title-tool-full-${data.value.cid}`
            );
            const notFullDom = $(
              `#ump-sdk-monitor-out-dialog-title-tool-not-full-${data.value.cid}`
            );
            monitorCardDom.addClass("ump-sdk-monitor-card-full-width-height");
            fullDom.attr("style", "display: none");
            notFullDom.attr("style", "display: block");
            // 全屏后禁止拖动，并且清空内联样式
            draggableInstance.disableDragging();
            if (id) {
              // 传入id，则弹窗嵌入到此id所在DOM内
              const targetDom = document.getElementById(
                `ump-sdk-monitor-out-dialog-${data.value.cid}`
              );
              targetDom.style.position = "fixed";
              targetDom.style.top = "0";
              targetDom.style.left = "0";
              targetDom.style.right = "unset";
              targetDom.style.bottom = "unset";
              targetDom.style.transform = "unset";
              $("body").append(targetDom);
            }
            var iWidth = monitorCardDom[0].clientWidth;
            var iHeight = monitorCardDom[0].clientHeight;
            console.log('视频监控窗口，最大化后，width:height = ', iWidth, ':', iHeight);
            if (iWidth < 1920) {
              iWidth = 1920;
              iHeight = 1080;
            }
            console.log('update width:height = ', iWidth, ':', iHeight);
            if (this.player[`player${data.value.cid}`]) {
              this.player[`player${data.value.cid}`].setRenderMaxStatus(true);
              this.player[`player${data.value.cid}`].changeVideResolution({
                width: iWidth,
                height: iHeight,
              });
            }
          }
        );
        // 退出全屏
        $(
          `#ump-sdk-monitor-out-dialog-title-tool-not-full-${data.value.cid}`
        ).click(() => {
          if (id) {
            // 传入id，则弹窗嵌入到此id所在DOM内
            draggableInstance.disableDragging();
          } else {
            // 还原后可以拖动
            draggableInstance.enableDragging();
          }
          const monitorCardDom = $(
            `#ump-sdk-monitor-out-dialog-${data.value.cid}`
          );
          const fullDom = $(
            `#ump-sdk-monitor-out-dialog-title-tool-full-${data.value.cid}`
          );
          const notFullDom = $(
            `#ump-sdk-monitor-out-dialog-title-tool-not-full-${data.value.cid}`
          );
          monitorCardDom.removeClass("ump-sdk-monitor-card-full-width-height");
          fullDom.attr("style", "display: block");
          notFullDom.attr("style", "display: none");
          window.compMaxZoomIn = false;
          if (id) {
            // 传入id，则弹窗嵌入到此id所在DOM内
            const targetDom = document.getElementById(
              `ump-sdk-monitor-out-dialog-${data.value.cid}`
            );
            targetDom.style.position = "relative";
            targetDom.style.top = "50%";
            targetDom.style.left = "50%";
            targetDom.style.right = "unset";
            targetDom.style.bottom = "unset";
            targetDom.style.transform = "translate(-50%,-50%)";
            $(`#${id}`).append(targetDom);
          }
          var iWidth = monitorCardDom[0].clientWidth;
          var iHeight = monitorCardDom[0].clientHeight;
          console.log('视频监控窗口，退出最大化后，width:height = ', iWidth, ':', iHeight);
          if (iWidth < 800) {
            iWidth = 800;
            iHeight = 450;
            console.log('update width:height = ', iWidth, ':', iHeight);
          }
          if (this.player[`player${data.value.cid}`]) {
            this.player[`player${data.value.cid}`].setRenderMaxStatus(false);
            this.player[`player${data.value.cid}`].changeVideResolution({
              width: parseInt(iWidth),
              height: parseInt(iHeight),
            });
          }
        });
        // 静音与取消静音操作
        const muteOrUnmuteHandlrt = (volume, cid) => {
          const muteDom = $(`#ump-sdk-monitor-out-dialog-mute-${cid}`);
          const unmuteDom = $(`#ump-sdk-monitor-out-dialog-unmute-${cid}`);
          if (volume === "0") {
            muteDom.attr("style", "display: none");
            unmuteDom.attr("style", "display: block");
          } else {
            muteDom.attr("style", "display: block");
            unmuteDom.attr("style", "display: none");
          }
          cloudICP.dispatch.device.setVolume({
            cid,
            volume,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat(
                    (volume === "0" ? this.dict["Mute_speaker"] : this.dict["Unmute_speaker"]) +
                      JSON.stringify(rsp)
                  )
                );
              }
            },
          });
        };
        // 静音
        $(`#ump-sdk-monitor-out-dialog-mute-${data.value.cid}`).click(() => {
          muteOrUnmuteHandlrt("0", data.value.cid);
        });
        // 取消静音
        $(`#ump-sdk-monitor-out-dialog-unmute-${data.value.cid}`).click(() => {
          muteOrUnmuteHandlrt("100", data.value.cid);
        });
        // 分发弹窗
        $(`#ump-sdk-monitor-out-dialog-dispatch-${data.value.cid}`).click(() => {
          const dispatchDom = $(`
        <div class="ump-sdk ump-sdk-monitor-out-dialog-dispatch-dialog-mask" id="ump-sdk-monitor-out-dialog-dispatch-dialog-mask-${
          data.value.cid
        }">
        <div class="ump-sdk-monitor-out-dialog-dispatch-dialog" id=${
          "ump-sdk-monitor-out-dialog-dispatch-dialog-" + data.value.cid
        }>
          <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-head">
          <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-title">${
            this.dict["Video_Distribution"]
          }</div>
          <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-close"></div>
          </div>
          <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-content">
          <label>
            <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-inputname">${
              this.dict["Personnel_Equipment"]
            }</div>
            <div>
            <input class="ump-sdk-monitor-out-dialog-dispatch-person" type="text" data-i18n-placeholder="ISDN_numbers_multiple_entries" autocomplete="off"/>
            </div>
          </label>
          <label>
            <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-inputname">${
              this.dict["Group"]
            }</div>
            <div>
            <input class="ump-sdk-monitor-out-dialog-dispatch-group" type="text" data-i18n-placeholder="js_ISDN_numbers" autocomplete="off"/>
            </div>
          </label>
          </div>
          <div class="ump-sdk-monitor-out-dialog-dispatch-dialog-bottom">
          <button type="button">${this.dict["Confirm"]}</button>
          </div>
        </div>
        </div>
      `);
          $("body").append(dispatchDom);
          $(".ump-sdk-monitor-out-dialog-dispatch-dialog-close").click(() => {
            dispatchDom.remove();
          });
          $(".ump-sdk-monitor-out-dialog-dispatch-dialog-bottom").click(() => {
            const personValue = $(
              ".ump-sdk-monitor-out-dialog-dispatch-dialog-content .ump-sdk-monitor-out-dialog-dispatch-person"
            )
              .val()
              .trim();
            const groupValue = $(
              ".ump-sdk-monitor-out-dialog-dispatch-dialog-content .ump-sdk-monitor-out-dialog-dispatch-group"
            )
              .val()
              .trim();
            const dispatchCallbackHandler = (
              dispatchRes,
              dispatchDom,
              personValue,
              groupValue
            ) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat(
                    "视频分发操作" + JSON.stringify(dispatchRes)
                  )
                );
              }
              if (dispatchRes.rsp === "0") {
                dispatchDom.remove();
                if (
                  !$(
                    `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-dispatch-list`
                  ).length
                ) {
                  $(
                    `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-dispatch`
                  ).after(
                    `<div class="ump-sdk-monitor-out-dialog-dispatch-list" title="${this.dict["Dispatch_list"]}"></div>`
                  );
                  $(
                    `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-dispatch-list`
                  ).click(() => {
                    const containerDom = $(
                      `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-dispatch-container`
                    );
                    if (containerDom.attr("data-show") === "0") {
                      containerDom.show();
                      containerDom.attr("data-show", "1");
                    } else {
                      containerDom.hide();
                      containerDom.attr("data-show", "0");
                    }
                  });
                }
                const allItem = [
                  ...personValue
                    .split(",")
                    .filter((ele) => ele.trim())
                    .map((e) => ({ isdn: e, isGroup: false })),
                  ...groupValue
                    .split(",")
                    .filter((ele) => ele.trim())
                    .map((e) => ({ isdn: e, isGroup: true })),
                ];
                allItem.forEach((e) => {
                  if (
                    !this.dispatchArr[`cid-${data.value.cid}`].some(
                      (ele) => ele.isdn === e.isdn && ele.isGroup === e.isGroup
                    )
                  ) {
                    this.dispatchArr[`cid-${data.value.cid}`].push({
                      isdn: e.isdn,
                      isGroup: e.isGroup,
                    });
                    const dom =
                      $(`<li class="ump-sdk-monitor-out-dialog-dispatch-item" id="ump-sdk-monitor-out-dialog-dispatch-item-${e.isdn}">
              <div class="ump-sdk-monitor-out-dialog-dispatch-item-name">${e.isdn}</div>
              <div class="ump-sdk-monitor-out-dialog-dispatch-item-status ump-sdk-monitor-out-dialog-dispatch-item-status-connection"
                data-isgroup=${e.isGroup} data-id=${e.isdn}
              ></div>
              </li>`);
                    $(
                      `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-dispatch-container`
                    ).append(dom);
                  }
                  // 针对群组的状态单独改变
                  if (e.isGroup) {
                    const groupStatus = "calling";
                    const groupData = {
                      eventName: "OnVideoDispatchStatusNotify",
                      rsp: "4021",
                      value: {
                        src: callee,
                        peerid: e.isdn,
                      },
                    };
                    this.changeDispatchLiDomStatus(groupData, groupStatus);
                  }
                });
              }
            };
            // 分发人员
            if (personValue) {
              const dispatchPersonArr = personValue
                .split(",")
                .filter((ele) => ele.trim())
                .map((e) => ({ isdn: e }));
              const param = {
                src: callee,
                fmt: "NO",
                dest: dispatchPersonArr,
                callback: (dispatchRes) => {
                  dispatchCallbackHandler(
                    dispatchRes,
                    dispatchDom,
                    personValue,
                    groupValue
                  );
                },
              };
              cloudICP.dispatch.video.dispatchVideo(param);
            }
            // 分发群组
            if (groupValue) {
              const dispatchGroupArr = groupValue
                .split(",")
                .filter((ele) => ele.trim())
                .map((e) => ({ isdn: e }));
              const param = {
                src: callee,
                fmt: "NO",
                dest: [],
                destGroups: dispatchGroupArr,
                callback: (dispatchRes) => {
                  dispatchCallbackHandler(
                    dispatchRes,
                    dispatchDom,
                    personValue,
                    groupValue
                  );
                },
              };
              cloudICP.dispatch.video.dispatchVideo(param);
            }
          });
        });
        // 浮层插入卡片根节点，底栏 PTZ 按钮已在模板中声明
        divDom.append(ptzDom);
        // 把 divDom 整体传入，同时管理底栏按钮和浮层面板
        this.bindPTZEvents(divDom, data.value.cid, callee);
        })
    }
    removeMonitorDom(cid) {
      let dialogDom = document.getElementById(
        `ump-sdk-monitor-out-dialog-${cid}`
      );
      this.clearTimerHandler("monitorTimer", cid);
      delete this.dispatchArr[cid];
      dialogDom.remove();
      this.monitor.id = ""; // 重置id
      cloudICP.dispatch.video.release({
        cid,
        callback: (rsp) => {
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat("监控主动挂断" + JSON.stringify(rsp))
            );
          }
          if (this.player[`player${cid}`]) {
            this.player[`player${cid}`].stop();
            this.player[`player${cid}`] = null;
            delete this.player[`player${cid}`];
          }
        },
      });
    }
    changeDispatchLiDomStatus(data, status) {
      const liIcon = $(
        `.ump-sdk-monitor-out-dialog-src-${data.value.src} #ump-sdk-monitor-out-dialog-dispatch-item-${data.value.peerid} .ump-sdk-monitor-out-dialog-dispatch-item-status`
      );
      liIcon.attr(
        "class",
        `ump-sdk-monitor-out-dialog-dispatch-item-status ump-sdk-monitor-out-dialog-dispatch-item-status-${status}`
      );
      liIcon.attr("title", "");
      liIcon.unbind("click");
      if (status === "calling") {
        liIcon.attr("title", this.dict["Cancel_Video_Distribution"]);
        liIcon.click(() => {
          const isGroup = liIcon.attr("data-isgroup");
          let param = null;
          if (isGroup === "true") {
            param = {
              src: data.value.src,
              dest: "",
              destGroup: liIcon.attr("data-id"),
              callback: (resData) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "取消对群组分发" + JSON.stringify(resData)
                    )
                  );
                }
                if (resData.rsp === "0") {
                  this.changeDispatchLiDomStatus(data, "holdup");
                }
              },
            };
          } else {
            param = {
              src: data.value.src,
              dest: liIcon.attr("data-id"),
              callback: (resData) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "取消对人员设备分发" + JSON.stringify(resData)
                    )
                  );
                }
              },
            };
          }
          cloudICP.dispatch.video.cancelVideoDispatch(param);
        });
      }
    }
    openMonitorDialog(data, style) {
      switch (data.eventName) {
        // 呼出事件
        case "OnDialOutProceeding":
          this.createMonitorDialogDom(data, style);
          break;
        // 呼出失败
        case "OnDialOutFailure":
          const tipDomFail = $(
            `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-tip`
          );
          tipDomFail.text(
            this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 振铃事件
        case "OnDialOutRinging":
          const tipDomRinging = $(
            `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-tip`
          );
          tipDomRinging.text(
            this.CommunicateStatusEnum[data.eventName + "-" + data.rsp]
          );
          break;
        // 通话建立
        case "OnCallConnect": {
          const tipDomRinging = $(
            `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-tip`
          );
          tipDomRinging.text("");
          // 计时间隔从 UIManager 配置读取（默认 1000ms）
          // 通过 cid 查找对应的 ump-sdk-monitor-out-dialog 实例索引，再读取配置
          const monitorItem = this.idMap.find((v) => v.cid === data.value.cid);
          const monitorTimerInterval = (monitorItem && monitorItem.monitorIndex !== undefined)
            ? (this.ui._getMultiConfig("ump-sdk-monitor-out-dialog", monitorItem.monitorIndex).timerInterval || 1000)
            : 1000;
          const timer = setInterval(() => {
            const tipDom = $(
              `#ump-sdk-monitor-out-dialog-${data.value.cid} .ump-sdk-monitor-out-dialog-title .ump-sdk-monitor-out-dialog-title-username`
            );
            const timeNum = Number(tipDom.attr("data-time")) + 1;
            tipDom.attr("data-time", timeNum);
            tipDom.text(
              `${
                data.value.calltype === "dispatch"
                  ? data.value.src
                  : data.value.callee
              } ${UMPSDK.timeHandler(timeNum)}`
            );
          }, monitorTimerInterval);
          try {
            this.player[`player${data.value.cid}`] = this.createYuvPlayer(
              data,
              document.getElementById(
                `${"ump-sdk-monitor-player-" + data.value.cid}`
              )
            );
          } catch (error) {
            console.log("MSP_Player", error);
          }
          const obj = {
            cid: data.value.cid,
            timer,
          };
          this.timer.monitorTimer.push(obj);
          break;
        }
      }
    }
    // 短彩信业务
    initMessageHandler() {
      /**
       * 初始化短彩信业务
       * @param {Array} targets 对端isdn组成的数组
       * @param {String} content 短信文本内容
       * @param {Object} attchement 附件File对象
       */
      this.msg.send = async (targets, content, attchement) => {
        if (!targets || !targets.length) {
          this.showMessage("Please_enter_the_ISDN", "warning");
          return;
        }
        if (!content && !attchement) {
          this.showMessage("enter_the_content_short", "warning");
          return;
        }
        // 短信发送
        if (content) {
          const msgidArr = targets.map((ite, index) => {
            const currentTime = new Date();
            return currentTime.getTime() + index;
          });
          const param = {
            dest: targets.join(";"),
            msgid: msgidArr.join(";"),
            content,
            callback: (res) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("短信发送结果" + JSON.stringify(res))
                );
              }
            },
          };
          cloudICP.dispatch.sms.sendDispSMS(param);
        }
        // 彩信发送
        if (attchement) {
          if (attchement.size / 1024 / 1024 > 20) {
            this.showMessage("attachment_size_20M", "warning");
            return;
          }
          let fileBuffer;
          const reader = new FileReader();
          // 文件读取成功后的回调函数
          reader.onload = function (e) {
            // e.target.result为文件的二进制数据
            fileBuffer = e.target.result;
          };
          reader.readAsArrayBuffer(attchement);
          const attachThumb = await this.getAttachThumb(attchement);
          const authorization = await this.attachAuthorization();
          const res = await this.uploadAttachment(attchement, fileBuffer);
          if (res == 200) {
            const dest = targets.map((ite) => {
              return {
                isdn: ite,
                msgid: this.msg.msgid,
              };
            });
            const param = {
              dest,
              content: "",
              attach: attchement.name,
              callback: (res) => {
                if (this.logCallback) {
                  this.logCallback(
                    UMPSDK.logInfoFormat("彩信发送结果" + JSON.stringify(res))
                  );
                }
              },
            };
            if (attachThumb) {
              param.attach_thumb = attachThumb;
            }
            cloudICP.dispatch.sms.sendDispMMS(param);
          } else {
            this.showMessage("MMS_sending_failed", "error");
          }
        }
      };
    }

    getSdkServerBaseUrl() {
        return "https://" + cloudICP.config["serverDomain"] + ":" + cloudICP.config["serverHttpPort"];
    }

    // 附件鉴权
    async attachAuthorization() {
      // 鉴权
      try {
        const postUrl = await fetch(this.getSdkServerBaseUrl() + "/attachment", {
          method: "GET",
        })
          .then((response) => {
            if (response.status === 401) {
              const wwwAuthenticate = response.headers.get("WWW-Authenticate");
              // 解析 WWW-Authenticate 头部中的参数
              this.parseWWWAuthenticate(wwwAuthenticate);
              return null;
            }
          })
          .catch((err) => {
            console.log(err);
          });
      } catch (err) {
        console.log("请求失败");
      }
    }
    async uploadAttachment(file, fileBuffer) {
      const formData = new FormData();
      formData.append("file", new Blob([fileBuffer]));
      formData.append("userid", this.isdn);
      const uploadtTime = String(new Date().getTime());
      this.msg.msgid = uploadtTime;
      formData.append("date", uploadtTime);
      formData.append("msgid", uploadtTime);
      return new Promise((resolve) => {
        fetch(this.getSdkServerBaseUrl() + "/attachment", {
          method: "POST",
          headers: {
            Authorization: this.msg.authorizationHeader,
          },
          body: formData,
        }).then((response) => {
          if (response.status == 200) {
            if (this.logCallback) {
              this.logCallback(UMPSDK.logInfoFormat("🚀附件上传成功"));
            }
            resolve(response.status);
          } else {
            if (this.logCallback) {
              this.logCallback(UMPSDK.logInfoFormat("❗附件上传失败"));
            }
            resolve("");
          }
        });
      });
    }

    // 处理返回的wwwAuthenticate
    parseWWWAuthenticate(header) {
      const params = {};
      const parts = header.split(","); // 根据逗号分隔多个参数
      parts[1] = parts[1] + "," + parts[2];
      parts.splice(2, 1);
      parts.forEach((part) => {
        const [key, value] = part.split("=");
        params[key.trim()] = value.replace(/"/g, "").trim(); // 去掉引号
      });
      // return params;
      this.handleAuthorization(params);
    }

    // 处理鉴权
    handleAuthorization(params) {
      const username = this.isdn;
      const password = this.isdnPwd;
      const method = "POST";
      const uri = "/attachment"; // 请求的 URI
      const qop = "auth";
      const algorithm = "SHA-256";

      // 计算 A1 和 A2
      const A1 = `${username}:${params["Digest realm"]}:${password}`;
      const A2 = `${method}:${uri}`;

      // 计算响应
      const nonceCount = "00000001"; // 计数器，通常是 1
      const cnonce = this.generateCnonce(); // 客户端生成的 nonce
      // const qop = 'auth'; // 质量保护
      const response = sha256(
        `${sha256(A1)}:${params.nonce}:${nonceCount}:${cnonce}:${qop}:${sha256(
          A2
        )}`
      );
      // 生成 Authorization 头部
      const authorizationHeader = `Digest username="${username}", realm="${params["Digest realm"]}", nonce="${params.nonce}", uri="${uri}", algorithm="${algorithm}", qop=${qop}, nc=${nonceCount}, cnonce="${cnonce}", response="${response}", opaque="${params.opaque}"`;
      this.msg.authorizationHeader = authorizationHeader;
    }

    // 在浏览器环境中使用window.cryptoAPI 生成conce
    generateCnonce(length = 16) {
      const array = new Uint8Array(length);
      window.crypto.getRandomValues(array);
      return Array.from(array, (byte) =>
        ("0" + byte.toString(16)).slice(-2)
      ).join("");
    }

    getAttachThumb(attchement) {
      return new Promise((resolve) => {
        if (["image/jpeg", "image/png"].includes(attchement.type)) {
          // 获取图片缩略图
          const reader = new FileReader();
          reader.readAsDataURL(attchement);

          // 调整缩略图尺寸或者质量，防止出现请求体过大的问题
          reader.onload = function (e) {
            const img = document.createElement("img");
            img.src = e.target.result;
            img.crossOrigin = "anonymous"; // 添加跨域属性
            img.onload = function () {
              const canvas = document.createElement("canvas");
              const { naturalWidth, naturalHeight } = img;
              const targetWidth = 200; // 设置缩略图的宽度
              const targetHeight = Math.round(
                (targetWidth * naturalHeight) / naturalWidth
              ); // 按比例计算缩略图的高度
              canvas.width = targetWidth;
              canvas.height = targetHeight;
              const context = canvas.getContext("2d");
              context.drawImage(img, 0, 0, targetWidth, targetHeight);
              const arr = canvas.toDataURL("image/jpeg").split("base64,");
              resolve(arr[1] || "");
            };
          };
        } else if (["video/mp4"].includes(attchement.type)) {
          // 获取视频缩略图
          const url = URL.createObjectURL(attchement);
          const video = document.createElement("video");
          video.setAttribute("crossOrigin", "anonymous");
          video.setAttribute("preload", "metadata");
          video.setAttribute("src", url);
          video.currentTime = 1; // 视频开始可能是黑屏状态
          video.addEventListener("loadeddata", function () {
            const canvas = document.createElement("canvas");
            const { videoWidth, videoHeight } = video;
            canvas.width = videoWidth;
            canvas.height = videoHeight;
            canvas
              .getContext("2d")
              .drawImage(video, 0, 0, videoWidth, videoHeight);
            const arr = canvas.toDataURL("image/jpeg").split("base64,");
            resolve(arr[1] || "");
          });
        } else {
          resolve("");
        }
      });
    }
    // 群组业务
    GroupCardStyle(style) {
      this.group.style = style;
    }
    initGroupHandler() {
      /**
       * 初始化群组业务
       * @param {String} groupId 群组isdn
       * @param {String} style 卡片样式
       */
      this.group.open = (groupId, style) => {
        if (!groupId) {
          this.showMessage("ISDN_of_the_group", "warning");
          return;
        }
        if (this.subscribGroupIsdn.some((ite) => ite.groupId === groupId)) {
          this.showMessage("group_has_subscribed", "warning");
          return;
        }
        const param = {
          grpid: groupId,
          callback: (res) => {
            if (res.rsp === "0") {
              this.subscribGroupIsdn.push({ cid: "", groupId });
              const obj = {
                isInit: true,
                value: {
                  grpid: groupId,
                },
              };
              this.openGroupDialog(obj, style);
            } else {
              this.showMessage(
                "Group_subscription_failed",
                "error",
                false,
                false,
                res.desc
              );
            }
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("群组订阅操作" + JSON.stringify(res))
              );
            }
          },
        };
        cloudICP.dispatch.group.subjoinTalkingGroup(param); // 订阅并自动加入组呼
      };
    }
    openGroupDialog(data, style) {
      // 捕获 SDK 实例引用，供内部事件回调（this 会被替换为 DOM）中访问 UIManager
      const sdk = this;
      const cachedDom = this.showDomFromCache(data.value.grpid, document.body);
      if (cachedDom) {
        if (this.logCallback) {
          this.logCallback(
            UMPSDK.logInfoFormat("派接组窗口从缓存中恢复。group: " + data.value.grpid)
          );
        }

        // 从缓存恢复时，重新应用 UIManager 中当前生效的配置（位置/尺寸/attrs）
        // 否则恢复的是隐藏前缓存的旧 DOM，用户通过 setStyle 设置的配置不会生效
        const $cached = $(cachedDom);
        const cachedIndexStr = $cached.attr("data-ui-index");
        const cachedIndex = cachedIndexStr !== undefined ? parseInt(cachedIndexStr, 10) : 0;
        const cachedConfig = this.ui._getMultiConfig("ump-sdk-group-card", cachedIndex);
        const cachedMerged = this.ui._mergeDeep(cachedConfig, style || {});
        this.ui._applyCssToDom($cached, "ump-sdk-group-card[" + cachedIndex + "]", cachedMerged);

        return; // 结束方法，不再执行后续的创建新 DOM 逻辑
      }

      // 多实例组件：注册到 UIManager 并获取合并后的配置
      // 配置优先级：业务 style > setStyle 预设/覆盖 > 默认值
      const groupIndex = this.ui._registerInstance("ump-sdk-group-card", data.value.grpid, null);
      const uiConfig = this.ui._getMultiConfig("ump-sdk-group-card", groupIndex);
      const mergedStyle = this.ui._mergeDeep(uiConfig, style || {});

      // 根据 position/offsetX/offsetY 计算 CSS 定位
      const posCss = this.ui._calcPosition(
        mergedStyle.position,
        mergedStyle.offsetX,
        mergedStyle.offsetY
      );

      const width = mergedStyle.width || "260px";
      const height = mergedStyle.height || "auto";
      // 群组卡片尺寸配置（从配置读取，原为硬编码）
      const contentBoxSize = mergedStyle.contentBoxSize;
      const contentSize = mergedStyle.contentSize;
      const iconSize = mergedStyle.iconSize;
      const iconColor = mergedStyle.iconColor;

      if (data.isInit) {
        const groupDom = $(
          `<div class="ump-sdk ump-sdk-group-card" style="background:${
            mergedStyle.bgColor
          };left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};width:${
            mergedStyle.width
          };height:${
            mergedStyle.height
          };border-color:${mergedStyle.borderColor};" id=${
            "ump-sdk-group-card-" + data.value.grpid
          }>
            <div class="ump-sdk-group-card-tip">
              <span>${this.dict["Group"]}：${data.value.grpid}</span>
              <div style="display: flex;align-items: center;height:12px">
                <svg style="cursor: pointer;height:12px" width="${iconSize}" heigth="12" t="1734574453170" class="icon" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg" p-id="3377" width="200" height="200"><path d="M853.333333 544H170.666667c-17.066667 0-32-14.933333-32-32s14.933333-32 32-32h682.666666c17.066667 0 32 14.933333 32 32s-14.933333 32-32 32z" p-id="3378" fill="${iconColor}"></path></svg>
                <div style="margin-left:8px;" class="ump-sdk-group-card-close-btn"></div>
              </div>
            </div>
            <div class="ump_sdk_group_card_speaker">
              <div id="" class="ump-sdk-group-card-speaker" style="${
                data.value.speaker ? "opacity: 1" : "opacity: 0"
              }">
              <span class="ump-sdk-group-card-speaker-name">${
                data.value.speaker
              } ${this.dict["lecture_progress"]}</span>
              <div class="ump-sdk-group-card-voice-effect">
                <span class="ump-sdk-group-card-voice-item"></span>
                <span class="ump-sdk-group-card-voice-item"></span>
                <span class="ump-sdk-group-card-voice-item"></span>
                <span class="ump-sdk-group-card-voice-item"></span>
                <span class="ump-sdk-group-card-voice-item"></span>
              </div>
            </div>
            </div>
            <div class="ump-sdk-group-card-content-box" style="width: ${contentBoxSize}px;height: ${contentBoxSize}px;display: flex;align-items: center;justify-content: center;cursor: move;">
              <div class="ump-sdk-group-card-content" style="width: ${contentSize}px;height: ${contentSize}px;display: flex;align-items: center;justify-content: center;cursor: pointer;">
                <div class="ump-sdk-group-card-btn ump-sdk-group-card-btn-no-speaker" data-i18n-title="Press_to_group_call" title="${this.dict["Press_to_group_call"]}">
                  <div class="ump-sdk-group-card-btn-talking">
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                    <div class="ump-sdk-group-card-btn-talking-item"></div>
                  </div>
                </div>
              </div>
            </div>
            <div class="ump-sdk-group-card-expansion-box" >
              <span class="ump-sdk-group-card-expansion-btn" data-isExpansion="0">${
                this.dict["Expand_members"]
              }</span>
            </div>
            <div class="ump-sdk-group-card-member-box"></div>
          </div>`
        );
        // 更新 UIManager 中实例的 DOM 引用
        const instance = this.ui._findInstance("ump-sdk-group-card", groupIndex);
        if (instance) {
          instance.dom = groupDom;
        }
        // 存储索引到 groupDom 上，关闭时用于注销
        groupDom.attr("data-ui-index", groupIndex);
        groupDom.attr("data-ui-id", `ump-sdk-group-card[${groupIndex}]`);
        // 初始状态为展开（0），收起状态标记为 1，供 setStyle 实时刷新时判断是否应用宽高
        groupDom.attr("data-ui-collapsed", "0");
        // 点击 SVG 时，只显示 .ump-sdk-group-card-content（收起）
        groupDom.find("svg").on("click", function () {
          $(this)
            .closest(".ump-sdk-group-card")
            .attr("data-ui-collapsed", "1")
            .css({
              width: "70px",
              height: "70px",
            })
            .find(
              ".ump-sdk-group-card-tip, .ump_sdk_group_card_speaker, .ump-sdk-group-card-expansion-box, .ump-sdk-group-card-member-box"
            )
            .hide();
        });

        // 点击 .ump-sdk-group-card-content 时，恢复之前的内容（展开）
        groupDom.find(".ump-sdk-group-card-content").on("click", function () {
          const parentCard = $(this).closest(".ump-sdk-group-card");
          // 实时读取 UIManager 中的最新配置，保证创建后通过 setStyle 修改的宽高在展开时生效；
          // 收起期间 setStyle 修改的宽高也会在展开时应用到 DOM
          const groupIndex = parseInt(parentCard.attr("data-ui-index"), 10);
          const currentConfig = sdk.ui._getMultiConfig(
            "ump-sdk-group-card",
            groupIndex
          );
          parentCard
            .attr("data-ui-collapsed", "0")
            .css({
              width: currentConfig.width,
              height: currentConfig.height,
            })
            .find(
              ".ump-sdk-group-card-tip, .ump_sdk_group_card_speaker, .ump-sdk-group-card-expansion-box, .ump-sdk-group-card-member-box"
            )
            .show();
        });
        groupDom
          .find(".ump-sdk-group-card-btn-no-speaker")
          .on("click", function (event) {
            event.stopPropagation();
          });
        $("body").append(groupDom);
        this.draggable(`ump-sdk-group-card-${data.value.grpid}`);
        // 关闭群组卡片
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-close-btn`
        ).click(async () => {
          this.unsubscribeTalkingGroup(data.value.grpid, groupDom);
        });
        // 组呼发起
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn`
        ).mousedown(() => {
          $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn`
          ).addClass("ump-sdk-group-card-btn-speaker");
          $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn-talking`
          ).attr("style", "display: block;");
          const param = {
            grpid: data.value.grpid,
            callback: (res) => {
              if (res.rsp !== "0") {
                this.showMessage(
                  "Group_call_initiation_failed",
                  "error",
                  false,
                  false,
                  res.desc
                );
              }
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("组呼发起" + JSON.stringify(res))
                );
              }
            },
          };
          cloudICP.dispatch.group.pttTalkingGroup(param);
        });
        // 组呼放权
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn`
        ).mouseup(() => {
          $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn`
          ).removeClass("ump-sdk-group-card-btn-speaker");
          $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-btn-talking`
          ).attr("style", "display: none;");
          const param = {
            grpid: data.value.grpid,
            callback: (res) => {
              if (res.rsp !== "0") {
                this.showMessage(
                  "Group_call_authorization_failed",
                  "error",
                  false,
                  false,
                  res.desc
                );
              }
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("组呼放权" + JSON.stringify(res))
                );
              }
            },
          };
          cloudICP.dispatch.group.pttreleaseTalkingGroup(param);
        });
        // 展开成员
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-expansion-btn`
        ).click(async () => {
          const expansionBtnDom = $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-expansion-btn`
          );
          const memberBoxDom = $(
            `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-member-box`
          );
          if (expansionBtnDom.attr("data-isExpansion") === "0") {
            expansionBtnDom.text(this.dict["close_members"]);
            expansionBtnDom.attr("data-isExpansion", "1");
            memberBoxDom.children().remove();
            // const resArr = await this.getGroupMember(data.value.grpid)
            let params = {
              grpid: data.value.grpid,
              callback: (data) => {
                console.log(data, "========data============");
                if (data.rsp === "0") {
                  const resArr = data.list;
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "查询群组成员成功" + JSON.stringify(data)
                    )
                  );
                  if (resArr && resArr.length > 0) {
                    resArr.forEach((ite) => {
                      const childrenDom = $(
                        `<p class="ump-sdk-group-card-member-p">${ite.isdn}</p>`
                      );
                      memberBoxDom.append(childrenDom);
                    });
                  }
                } else {
                  this.logCallback(
                    UMPSDK.logInfoFormat(
                      "查询群组成员失败" + JSON.stringify(data)
                    )
                  );
                }
              },
            };
            cloudICP.dispatch.query.queryTalkingGroupMembersV1(params); // 无法对派接组进行查询
          } else {
            expansionBtnDom.text(this.dict["Expand_members"]);
            expansionBtnDom.attr("data-isExpansion", "0");
            memberBoxDom.children().remove();
          }
        });
      } else if (data && data.value && data.value.speaker) {
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-speaker`
        ).attr("style", "opacity: 1;");
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-speaker-name`
        ).text(`${data.value.speaker} ${this.dict["lecture_progress"]}`);
        if (this.Emergency.includes("紧急组呼")) {
          $(`#ump-sdk-group-card-${data.value.grpid}`)
            .addClass("border-red")
            .removeClass("border-none");
        }
      } else if (data && data.value && !data.value.speaker) {
        $(
          `#ump-sdk-group-card-${data.value.grpid} .ump-sdk-group-card-speaker`
        ).attr("style", "opacity: 0;");
        if (!this.Emergency.includes("紧急组呼")) {
          $(`#ump-sdk-group-card-${data.value.grpid}`)
            .addClass("border-none")
            .removeClass("border-red");
        }
      }
    }
    unsubscribeTalkingGroup(grpid, groupDom) {
      // 去订阅
      const param = {
        grpid,
        callback: (result) => {
          if (this.isPatchGroup(grpid)) {
            this.hideDomToCache(grpid, groupDom[0]); // 传入原生 DOM 元素
            this.subscribGroupIsdn = this.subscribGroupIsdn.filter(
              (ite) => ite.groupId !== grpid
            );
            this.showMessage("Group_subscription_successful", "success");
          } else {
            if (result.rsp === "0") {
              // 从 UIManager 注销该群组实例（索引立即释放，下次创建可复用）
              const groupIdx = groupDom.attr("data-ui-index");
              if (groupIdx !== undefined) {
                this.ui._unregisterInstance("ump-sdk-group-card", parseInt(groupIdx, 10));
              }
              groupDom.remove();
              this.subscribGroupIsdn = this.subscribGroupIsdn.filter(
                (ite) => ite.groupId !== grpid
              );
              this.showMessage("Group_subscription_successful", "success");
            } else {
              this.showMessage(
                "Group_subscription_failed" + result.desc,
                "error"
              );
            }
          }
          if (this.logCallback && !this.isPatchGroup(grpid)) {
            this.logCallback(
              UMPSDK.logInfoFormat("群组去订阅操作" + JSON.stringify(result))
            );
          }
        },
      };
      cloudICP.dispatch.group.unsubscribeTalkingGroup(param);
    }
    hideDomToCache(cacheKey, element) {
      if (!element || !element.parentNode) {
        if (this.logCallback) {
          this.logCallback(
            UMPSDK.logInfoFormat("[DOM Cache] 元素不存在或没有父节点, 无法缓存。Key: " + cacheKey)
          );
        }
        return;
      }

      element.style.display = 'none';
      element.parentNode.removeChild(element);
      this.patchGroupCache.set(cacheKey, element);
    }

    showDomFromCache(cacheKey, targetParentNode) {
      if (!this.patchGroupCache.has(cacheKey)) {
        if (this.logCallback) {
          this.logCallback(
            UMPSDK.logInfoFormat("[DOM Cache] 缓存不存在。Key: " + cacheKey)
          );
        }
        return null;
      }

      const element = this.patchGroupCache.get(cacheKey);

      if (targetParentNode) {
        targetParentNode.appendChild(element);
      } else {
          // 如果没有指定父节点，则可以尝试插入到 body 或您定义的默认容器
          document.body.appendChild(element); 
      }

      element.style.display = '';
      return element;
    }

    getGroupMember(groupId) {
      return new Promise((resolve) => {
        fetch(this.url + "/api/v2/resource/groups/" + groupId, {
          method: "GET",
          headers: {
            Authorization: "token " + this.accessToken,
          },
        })
          .then((response) => response.json())
          .then((data) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("获取群组成员：" + JSON.stringify(data))
              );
            }
            if (data && data.data && Array.isArray(data.data.member)) {
              resolve(data.data.member);
            } else {
              resolve([]);
            }
          })
          .catch((error) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat(
                  "❗获取群组成员失败：" + JSON.stringify(error)
                )
              );
            }
            resolve([]);
          });
      });
    }
    
    isPatchGroup(groupId) {
      return new Promise((resolve) => {
        const apiCallbackHandler = (data) => {
          let result = false;
          if (data.rsp === '0') {
            result = true;
          } else if (data.rsp === '-1') {
            result = false;
          } else {
            if (this.logCallback) {
              this.logCallback(UMPSDK.logInfoFormat('查询派接组属性失败：' + JSON.stringify(data)));
            }
          }
          this.patchGroupMap.set(groupId, result);
          resolve(result);
        };
    
        cloudICP.dispatch.query.queryPatchGroupInfo({
          grpid: String(groupId),
          callback: apiCallbackHandler
        });
      });
    }

    //============================会议相关业务代码==================================
    // 会议初始化构造函数
    meetingCardStyle(style) {
      this.metting.style = style;
    }
    initMetingHandler() {
      this.metting.dial = (mettingType, obj, style, id = "ump-sdk-metting-player") => {
        if (this.mode === "explore_more" && !id)
          return this.showMessage("playerContainerID is invalid", "error");
        console.log(obj, "----------------------");
        this.metting.style = style;
        const mettingDialog = document.getElementsByClassName(
          `ump-sdk-metting-out-dialog`
        );
        if (mettingDialog.length) {
          this.showMessage("meeting_already_exists", "warning");
          return;
        }
        let param = "";
        this.metting.isJoin = false;
        this.metting.carmerStatus = obj.carmerStatus;
        this.metting.macStatus = obj.macStatus;
        obj.memberInfos.forEach((ite, index) => {
          let result = this.metting.userInfoList.find(
            (item) => item.isdn === ite.number
          );
          if (result) {
            if (result.category === "1") {
              ite.isCamera = "true";
            } else {
              ite.isCamera = "false";
            }
            if (result.category === "1") {
              ite.h265 = "true";
            } else {
              ite.h265 = "false";
            }
          } else {
            ite.isCamera = "false";
            ite.h265 = "false";
          }
        });
        console.log(
          obj.memberInfos,
          "=============根据用户能力设置isCamera、h265的值================"
        );
        if (mettingType === "immediately") {
          // 即时会议
          param = {
            isVideo: String(obj.carmerStatus),
            confRate: obj.confRate || "",
            memberInfos: obj.memberInfos || [],
            windowInfo: obj.windowInfo || {
              mode: this.mode === "explore_more" ? undefined : "wssflow",
              width: 800,
              height: 450,
              videoResizeMode: 0,
            },
            playerContainerID: id,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("发起即时会议" + JSON.stringify(rsp))
                );
              }
              this.cardStyle.monitorStyle = obj.style;
            },
          };
          console.log(param, "==========即时会议参数============");
          cloudICP.dispatch.conf.createConf(param);
        } else if (mettingType === "appoint") {
          // 预约会议
          param = {
            isVideo: "true",
            confRate: "",
            time: obj.time || "",
            timeZone: obj.timeZone || "",
            timeZoneName: obj.timeZoneName || "",
            memberInfos: obj.memberInfos || [],
            windowInfo: obj.windowInfo || {
              mode: this.mode === "explore_more" ? undefined : "wssflow",
              width: 800,
              height: 450,
              showToolbar: 0,
              posX: 0,
              posY: 0,
              videoResizeMode: 0,
            },
            playerContainerID: id,
            callback: (rsp) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat("发起预约会议" + JSON.stringify(rsp))
                );
              }
              this.cardStyle.monitorStyle = obj.style;
            },
          };
          console.log(param, "==========预约会议参数============");
          cloudICP.dispatch.conf.createConf(param);
        }
      };
    }
    /*静音会议*/
    muteConference(data) {
      let param = {
        confId: data.value.confId,
        isMute: JSON.stringify(this.metting.macStatus),
        number: this.isdn,
        callback: (data) => {},
      };
      cloudICP.dispatch.conf.muteConfMember(param);
    }
    /*会议上墙*/
    conferenceVideoWall(data) {
      if (this.metting.carmerStatus) {
        let param = {
          confId: data.value.confId,
          number: this.isdn,
          callback: (data) => {},
        };
        cloudICP.dispatch.conf.broadcastConfMember(param);
      }
    }
    // 主动入会
    async activeMetting(obj, style, id = "ump-sdk-metting-player") {
      if (this.mode === "explore_more" && !id)
        return this.showMessage("playerContainerID is invalid", "error");
      this.metting.style = style;
      let param = {
        confId: obj.confId,
        unifiedAccessCode: obj.unifiedAccessCode,
        passcode: obj.passcode,
        isVideo: "true",
        windowInfo: {
          width: 800,
          height: 450,
          mode: this.mode === "explore_more" ? undefined : "wssflow",
          videoResizeMode: 0,
        },
        playerContainerID: id,
        callback: (data) => {
          if (data.rsp === "0") {
            this.logCallback(
              UMPSDK.logInfoFormat("主动入会成功" + JSON.stringify(data))
            );
          } else {
            this.logCallback(
              UMPSDK.logInfoFormat("主动入会失败" + JSON.stringify(data))
            );
          }
        },
      };
      this.metting.Attendees = []; // 主动入会的会议成员信息list数组
      this.metting.isJoin = true; // 加入会议和创建会议都会进入3003状态码，因此采用锚点进行区分
      // 主动入会没有 OnCreateConfSuccess 通知，主动写入 infoMation 供会议详情/复制会议信息使用
      this.metting.infoMation = {
        value: {
          confId: obj.confId,
          unifiedAccessCode: obj.unifiedAccessCode,
          passcode: obj.passcode,
        },
      };
      cloudICP.dispatch.conf.joinConf(param);
    }
    // 查询调度员调度员是否存在未退出会议
    queryingTheConferenceStatus() {
      let param = {
        callback: (rsp) => {
          if (this.logCallback) {
            this.logCallback(
              UMPSDK.logInfoFormat(
                "查询当前登录坐席是否存在会议" + JSON.stringify(rsp)
              )
            );
          }
        },
      };
      cloudICP.dispatch.conf.queryConfListByAttendee(param);
    }
    closeMetting(data) {
      let dom = document.getElementsByClassName(
        "ump-sdk-metting-endConference"
      )[0];
      if (dom.innerHTML === this.dict["Leave_meeting"]) {
        let param = {
          cid: data.value.cid,
          callback: (res) => {
            if (res.rsp === "0") {
              UMPSDK.logInfoFormat("离开会议成功" + JSON.stringify(res));
            } else {
              UMPSDK.logInfoFormat("离开会议失败" + JSON.stringify(res));
            }
          },
        };
        console.log("主动离开会议，容器移除❌❌❌");
        if (data.value.isVideo === "true") {
          cloudICP.dispatch.conf.exitVideoConf(param);
        } else if (data.value.isVideo === "false") {
          cloudICP.dispatch.conf.exitAudioConf(param);
        } else {
          cloudICP.dispatch.conf.endConf(param);
        }
        const dom = document.getElementById(
          `ump-sdk-metting-out-dialog-${data.value.confId}`
        );
        if (dom) {
          // 从 UIManager 注销该会议实例（索引立即释放，下次创建可复用）
          const mettingIdx = dom.getAttribute("data-ui-index");
          if (mettingIdx !== null) {
            this.ui._unregisterInstance("ump-sdk-metting-out-dialog", parseInt(mettingIdx, 10));
          }
          dom.remove();
        }
      } else {
        let param = {
          confId: data.value.confId,
          callback: (res) => {
            if (res.rsp === "0") {
              UMPSDK.logInfoFormat("主动结束成功" + JSON.stringify(res));
            } else {
              UMPSDK.logInfoFormat("主动结束失败" + JSON.stringify(res));
            }
          },
        };
        console.log("主动结束会议，容器移除❌❌❌");
        cloudICP.dispatch.conf.endConf(param);
        const dom = document.getElementById(
          `ump-sdk-metting-out-dialog-${data.value.confId}`
        );
        if (dom) {
          // 从 UIManager 注销该会议实例（索引立即释放，下次创建可复用）
          const mettingIdx = dom.getAttribute("data-ui-index");
          if (mettingIdx !== null) {
            this.ui._unregisterInstance("ump-sdk-metting-out-dialog", parseInt(mettingIdx, 10));
          }
          dom.remove();
        }
      }
      // 本地离开/结束会议时释放WebGL播放器，避免上下文累积
      this.releasePlayerByCid(data.value?.cid);
      this.clearTimerHandler("videoTimer", this.metting.cid);
      this.metting.setGridPerson = [];
      this.metting.setPageGridPerson = [];
      this.metting.cid = null;
    }
    // 根据画面布局，设置会场布局生成的网格数量
    getGirdNum(type) {
      switch (
        type // 会场布局样式与画面布局保持一致,设置布局网格
      ) {
        case "CP_1_1":
          return (this.metting.girdNum = [1]);
          break;
        case "CP_2_1":
          return (this.metting.girdNum = [1, 2]);
          break;
        case "CP_3_4":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_4_1":
          return (this.metting.girdNum = [1, 2, 3, 4]);
          break;
        case "CP_5_1":
          return (this.metting.girdNum = [1, 2, 3, 4, 5]);
          break;
        case "CP_6_1":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_7_1":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_7_2":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_8_1":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_9_1":
          return (this.metting.girdNum = [1, 2, 3, 4, 5, 6, 7, 8, 9]);
          break;
        case "CP_10_1":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_10_5":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_13_5":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
        case "CP_16_1":
          return (this.metting.girdNum = [
            1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16,
          ]);
          break;
      }
    }
    // 根据type类型获取不同布局的网格类名集合
    getGridClassName(type) {
      switch (
        type // 会场布局样式与画面布局保持一致,设置布局网格
      ) {
        case "CP_1_1":
          return (this.metting.gridClassName = ["grid0"]);
          break;
        case "CP_2_1":
          return (this.metting.gridClassName = ["grid0", "grid1"]);
          break;
        case "CP_3_4":
          return (this.metting.gridClassName = ["grid0", "grid1", "grid2"]);
          break;
        case "CP_4_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
          ]);
          break;
        case "CP_5_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
          ]);
          break;
        case "CP_6_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
          ]);
          break;
        case "CP_7_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
          ]);
          break;
        case "CP_7_2":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
          ]);
          break;
        case "CP_8_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
          ]);
          break;
        case "CP_9_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
            "grid8",
          ]);
          break;
        case "CP_10_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
            "grid8",
            "grid9",
          ]);
          break;
        case "CP_10_5":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
            "grid8",
            "grid9",
          ]);
          break;
        case "CP_13_5":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
            "grid8",
            "grid9",
            "grid10",
            "grid11",
            "grid12",
          ]);
          break;
        case "CP_16_1":
          return (this.metting.gridClassName = [
            "grid0",
            "grid1",
            "grid2",
            "grid3",
            "grid4",
            "grid5",
            "grid6",
            "grid7",
            "grid8",
            "grid9",
            "grid10",
            "grid11",
            "grid12",
            "grid13",
            "grid14",
            "grid15",
          ]);
          break;
      }
    }
    // 创建会议弹窗
    openMettingDialog(data, style) {
      const callee =
        data.value.calltype === "dispatch" ? data.value.src : data.value.callee;
      let whetherToViewParticipants = true;

      // 多实例组件：注册到 UIManager 并获取合并后的配置
      // 配置优先级：业务 style > setStyle 预设/覆盖 > 默认值
      const mettingIndex = this.ui._registerInstance("ump-sdk-metting-out-dialog", data.value.confId, null);
      const uiConfig = this.ui._getMultiConfig("ump-sdk-metting-out-dialog", mettingIndex);
      const mergedStyle = this.ui._mergeDeep(uiConfig, style || {});

      // 背景色优先使用 style.bgColor，为空时回退到 bgColorFallback
      const bgColor = mergedStyle.bgColor || mergedStyle.bgColorFallback;

      // 根据 position/offsetX/offsetY 计算 CSS 定位
      const posCss = this.ui._calcPosition(
        mergedStyle.position,
        mergedStyle.offsetX,
        mergedStyle.offsetY
      );

      const mettDom = $(`
        <div class="ump-sdk ump-sdk-metting-card" style="background:${
          bgColor
        };left:${posCss.left || "auto"};top:${posCss.top || "auto"};right:${posCss.right || "auto"};bottom:${posCss.bottom || "auto"};width:${
          mergedStyle.width
        };height:${
          mergedStyle.height
        };border-color:${mergedStyle.borderColor}" id="${
          "ump-sdk-metting-out-dialog-" + data.value.confId
        }" data-ui-index="${mettingIndex}" data-ui-id="ump-sdk-metting-out-dialog[${mettingIndex}]">
         <div style="background:${bgColor};border-color:${
          mergedStyle.borderColor
        }" class="ump-sdk-metting-headerInfo">
           <div class="ump-sdk-metting-headerInfo-userCreate"> 
             <span class="ump-sdk-metting-headerInfo-userCreate-title">${
               data.value.caller
             }<span> ${this.dict["Create_meeting"]}</span></span>
             <span class="ump-sdk-metting-headerInfo-userCreate-info" id="${
               "ump-sdk-metting-headerInfo-userCreate-info-" + data.value.cid
             }"></span>
             <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard">
               <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo">
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">${this.dict["Meeting_info"]}</span>
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-copy"></span>
               </div>
               <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetID">
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">${this.dict["Meeting_ID"]}</span>
                 <span>${this.metting.infoMation?.value.confId}</span>
               </div>
               <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetType">
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">${this.dict["Meeting_type"]}</span>
                 <span>${this.dict["Video_meeting"]}</span>
               </div>
               <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetPwd">
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">${this.dict["Meeting_password"]}</span>
                 <span>${this.metting.infoMation?.value.passcode}</span>
               </div>
               <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetCid">
                 <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">${this.dict["Access_number"]}</span>
                 <span>${
                   this.metting.infoMation?.value.unifiedAccessCode
                 }</span>
               </div>
             </div>
           </div>
           <div class="ump-sdk-metting-headerInfo-TimesBox">
             <div class="ump-sdk-metting-headerInfo-TimesBox-meetStart">${this.dict["Meeting_started"]}</div>
             <div class="ump-sdk-metting-headerInfo-TimesBox-timeNow" data-time="0"></div>
             <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout" id="ump-sdk-metting-headerInfo-TimesBox-videoLayout-grad">
               <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-icon"></div>
               <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-set">${this.dict["Video_Layout"]}</div>
               <div style="${
                 this.metting.style
               }" class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout">
                 <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-ul">
                  ${this.metting.layoutType
                    .map((item) => {
                      return `<div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-li ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-li-${
                        item.icon
                      }">
                   <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-icon ${
                     item.icon
                   }" type="${item.type}" ></div>
                   <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-typeName">${
                     this.getLang() == "zh" ? item.name : item.nameEn
                   }</div>
                  </div>`;
                    })
                    .join("")}
                 </div>
               </div>
             </div>
           </div>
           <div class="ump-sdk-metting-headerInfo-ActionsBox">
             <div class="ump-sdk-metting-headerInfo-ActionsBox-square" id="ump-sdk-metting-headerInfo-ActionsBox-square"></div>
             <div class="ump-sdk-metting-headerInfo-ActionsBox-not-square" id="ump-sdk-metting-headerInfo-ActionsBox-not-square"></div>
             <div class="ump-sdk-metting-headerInfo-ActionsBox-close"></div>
           </div>
           <div></div>
           <div></div>
         </div>
         <div style="background:${style.bgColor};border-color:${
        style.borderColor
      }" class="ump-sdk-metting-player" id="ump-sdk-metting-player"></div>
         <div style="background:${style.bgColor};border-color:${
        style.borderColor
      }" class="ump-sdk-metting-footerActive">
             <div class="ump-sdk-metting-box">
               <div class="ump-sdk-metting-Mic">
                 <div class="ump-sdk-metting-audio"> </div>
                 <div class="ump-sdk-metting-mute"> </div>
                 <div data-i18n="Mute" class="ump-sdk-metting-text">${this.dict["Mute"]}</div>
               </div>
               <div class="ump-sdk-metting-requests">
                 <div class="ump-sdk-metting-requestsimg"></div>
                 <div data-i18n="Invitation" class="ump-sdk-metting-text">${this.dict["Invitation"]}</div>
               </div>
               <div class="ump-sdk-metting-requests-person">
               <textarea data-i18n-placeholder="ISDN_placeholder" class="ump-sdk-metting-requests-input" id="ump-sdk-metting-requests-input-${
                 data.value.caller
               }"></textarea>
               </div>
               <div class="ump-sdk-metting-viewAttendees">
                 <div class="ump-sdk-metting-viewAttendees-img"></div>
                 <div data-i18n="View_Participants" class="ump-sdk-metting-text ump-sdk-metting-viewAttendees-open">${this.dict["View_Participants"]}</div>
                 <div data-i18n="Close_Participants" class="ump-sdk-metting-text ump-sdk-metting-viewAttendees-close">${this.dict["Close_Participants"]}</div>
               </div>
            </div>
            <button data-i18n="End_meeting" class="ump-sdk-metting-endConference" id="ump-sdk-metting-endConference">${this.dict["End_meeting"]}</button>
         </div>
         <div style="background:${style.bgColor};border-color:${
        style.borderColor
      }" class="ump-sdk-metting-right">
           <div class="ump-sdk-metting-right-participant">${this.dict["Attendees"]}（<span id="ump-sdk-metting-right-participant-online">1</span>/<span id="ump-sdk-metting-right-participant-totle">3</span>）</div>
           <div class="ump-sdk-metting-right-userList">
             <div class="ump-sdk-metting-right-userList-top" id="ump-sdk-metting-right-userList-top"></div>
             <div class="ump-sdk-metting-right-userList-otherUser" id="ump-sdk-metting-right-userList-otherUser"></div>
             <div class="ump-sdk-metting-right-userList-fotterAction">
               <div data-i18n="Silent_throughout_the_venue" class="ump-sdk-metting-right-userList-fotterAction-audience" id="ump-sdk-metting-right-userList-fotterAction-audience">${this.dict["Silent_throughout_the_venue"]}</div>
               <div data-i18n="One_click_call" class="ump-sdk-metting-right-userList-fotterAction-allcall" id="ump-sdk-metting-right-userList-fotterAction-allcall">${this.dict["One_click_call"]}</div>
               <div data-i18n="Venue_layout" class="ump-sdk-metting-right-userList-fotterAction-setLayout" id="ump-sdk-metting-right-userList-fotterAction-setLayout">${this.dict["Venue_layout"]}</div>
             </div>
           </div>
         </div>
         <div style="background:${style.bgColor};border-color:${
        style.borderColor
      }" class="ump-sdk-meeting-layout">
          <div class="ump-sdk-meeting-layout-header">
           <div data-i18n="Venue_Setup" class="ump-sdk-meeting-layout-header-title">${this.dict["Venue_Setup"]}</div>
           <div class="ump-sdk-meeting-layout-header-ESC"></div>
          </div>
          <div class="ump-sdk-meeting-layout-content">
           <div class="ump-sdk-meeting-layout-content-left">
            <div data-i18n="List_of_Attendees" class="ump-sdk-meeting-layout-content-left-title">${this.dict["List_of_Attendees"]}</div>
            <div class="ump-sdk-meeting-layout-content-left-personBox" id="ump-sdk-meeting-layout-content-left-personBox"></div>
           </div>
           <div class="ump-sdk-meeting-layout-content-middle">
            <div class="ump-sdk-meeting-layout-content-middle-iconbox">
             <div class="ump-sdk-meeting-layout-content-middle-iconbox-num1"></div>
             <div class="ump-sdk-meeting-layout-content-middle-iconbox-num2"></div>
            </div>
           </div>
           <div class="ump-sdk-meeting-layout-content-right">
            <div class="ump-sdk-meeting-layout-content-right-header">
             <div data-i18n="Venue_Layout_Plan" class="ump-sdk-meeting-layout-content-right-header-title">${this.dict["Venue_Layout_Plan"]}</div>
             <div data-i18n="Clear_All_with_One_Click" class="ump-sdk-meeting-layout-content-right-header-clear">${this.dict["Clear_All_with_One_Click"]}</div>
            </div>
            <div class="ump-sdk-meeting-layout-content-right-content" id="ump-sdk-meeting-layout-content-right-content">
          
            </div>
           </div>
          </div>
          <div class="ump-sdk-meeting-layout-footer">
            <div data-i18n="Cancel" class="ump-sdk-meeting-layout-footer-cancel">${this.dict["Cancel"]}</div>
            <div data-i18n="Confirm" class="ump-sdk-meeting-layout-footer-sure">${this.dict["Confirm"]}</div>
          </div>
         </div>
        </div>
      `);
      // 更新 UIManager 中实例的 DOM 引用（注册时传 null，现在补上）
      const mettingInstance = this.ui._findInstance("ump-sdk-metting-out-dialog", mettingIndex);
      if (mettingInstance) {
        mettingInstance.dom = mettDom;
      }
      $("body").append(mettDom);
      // 创建完成后统一走 _applyCssToDom 重新应用完整配置（位置/尺寸/外观/headerTop/footerBottom/attrs 等），
      // 与其他组件创建路径保持一致；事后 setStyle 走的是同一条路径，行为完全对等
      this.ui._applyCssToDom(mettDom, `ump-sdk-metting-out-dialog[${mettingIndex}]`, mergedStyle, { skipPosition: false });
      let that = this;
      const draggableInstance = this.draggable(
        `ump-sdk-metting-out-dialog-${data.value.confId}`
      );
      const meetPlayerDom = document.getElementById(
        "ump-sdk-metting-player"
      );
      const videoTimer = setInterval(() => {
        // 通话计时
        const tipDom = $(`.ump-sdk-metting-headerInfo-TimesBox-timeNow`);
        const timeNum = Number(tipDom.attr("data-time")) + 1;
        tipDom.attr("data-time", timeNum);
        tipDom.text(`${UMPSDK.timeHandler(timeNum)}`);
      }, 1000);
      const obj = {
        cid: data.value.cid,
        timer: videoTimer,
      };
      // 链接会议
      this.timer.videoTimer.push(obj);
      this.metting.cid = data.value.cid;
      try {
        this.player[`player${data.value.cid}`] = this.createYuvPlayer(
          data,
          meetPlayerDom
        );
      } catch (error) {
        console.log("MSP_Player", error);
      }
      try {
        this.player[`player${data.value.cid}`].changeVideResolution({
          width: 800,
          height: 450,
        });
      } catch (error) {
        console.log("MSP_Player", error);
      }
      // 点击查看会议详情
      let MettingInfoTarget = false;
      let MettingInfoCard = document.getElementsByClassName(
        "ump-sdk-metting-headerInfo-userCreate-info-showCard"
      )[0];
      $(".ump-sdk-metting-headerInfo-userCreate-info").click(() => {
        MettingInfoTarget = !MettingInfoTarget;
        if (MettingInfoTarget) {
          MettingInfoCard.style.display = "block";
        } else {
          MettingInfoCard.style.display = "none";
        }
      });
      // 按钮主动结束会议
      $(".ump-sdk-metting-endConference").click(() => {
        this.closeMetting(data);
      });
      // X按钮主动结束会议
      $(".ump-sdk-metting-headerInfo-ActionsBox-close").click(() => {
        this.closeMetting(data);
      });
      // 全屏会议
      $(`#ump-sdk-metting-headerInfo-ActionsBox-square`).click(() => {
        const mettingCardDom = $(
          `#ump-sdk-metting-out-dialog-${data.value.confId}`
        );
        const square = document.getElementById(
          `ump-sdk-metting-headerInfo-ActionsBox-square`
        );
        const notsquare = document.getElementById(
          `ump-sdk-metting-headerInfo-ActionsBox-not-square`
        );
        const headerBox = document.getElementsByClassName(
          "ump-sdk-metting-headerInfo"
        )[0];
        const footerBox = document.getElementsByClassName(
          "ump-sdk-metting-footerActive"
        )[0];
        const viewAttendees = document.getElementsByClassName(
          "ump-sdk-metting-viewAttendees"
        )[0];
        const requests = document.getElementsByClassName(
          "ump-sdk-metting-requests"
        )[0];
        mettingCardDom.addClass("ump-sdk-metting-card-full-width-height");
        square.style.display = "none";
        viewAttendees.style.display = "none";
        requests.style.display = "none";
        notsquare.style.display = "block";
        // 头部底部已改为流式布局，无需设置 top/bottom/width
        headerBox.style.top = "";
        headerBox.style.width = "";
        footerBox.style.bottom = "";
        footerBox.style.width = "";
        // 全屏下不外凸，清空 headerTop/footerBottom 设置的 margin，避免残留
        headerBox.style.marginTop = "";
        footerBox.style.marginBottom = "";
        footerBox.style.background = "rgba(0,0,0,0)";
        headerBox.style.background = "rgba(0,0,0,0)";
        // 全屏后禁止拖动，并且清空内联样式
        draggableInstance.disableDragging();
        var iWidth = mettingCardDom[0].clientWidth;
        var iHeight = mettingCardDom[0].clientHeight;
        console.log('视频会议窗口，最大化后，width:height = ', iWidth, ':', iHeight);
        if (iWidth < 1920) {
          iWidth = 1920;
          iHeight = 1080;
          console.log('update width:height = ', iWidth, ':', iHeight);
        }
        if (this.player[`player${data.value.cid}`]) {
          this.player[`player${data.value.cid}`].changeVideResolution({
            width: iWidth,
            height: iHeight,
          });
        }
      });
      // 结束全屏
      $("#ump-sdk-metting-headerInfo-ActionsBox-not-square").click(() => {
        const mettingCardDom = $(
          `#ump-sdk-metting-out-dialog-${data.value.confId}`
        );
        const square = document.getElementById(
          `ump-sdk-metting-headerInfo-ActionsBox-square`
        );
        const notsquare = document.getElementById(
          `ump-sdk-metting-headerInfo-ActionsBox-not-square`
        );
        const headerBox = document.getElementsByClassName(
          "ump-sdk-metting-headerInfo"
        )[0];
        const footerBox = document.getElementsByClassName(
          "ump-sdk-metting-footerActive"
        )[0];
        const viewAttendees = document.getElementsByClassName(
          " ump-sdk-metting-viewAttendees"
        )[0];
        const requests = document.getElementsByClassName(
          "ump-sdk-metting-requests"
        )[0];
        square.style.display = "block";
        viewAttendees.style.display = "block";
        requests.style.display = "block";
        notsquare.style.display = "none";
        // 头部底部已改为流式布局，清除全屏时残留的 top/bottom/width 内联样式
        headerBox.style.top = "";
        headerBox.style.width = "";
        footerBox.style.bottom = "";
        footerBox.style.width = "";
        // 清空全屏时被重置的 margin，由配置默认值或后续 setStyle 决定（默认 0 不外凸）
        headerBox.style.marginTop = "";
        footerBox.style.marginBottom = "";
        footerBox.style.background = style.bgColor ? style.bgColor : "#044069";
        headerBox.style.background = style.bgColor ? style.bgColor : "#044069";
        draggableInstance.enableDragging();
        mettingCardDom.removeClass("ump-sdk-metting-card-full-width-height");
        var iWidth = mettingCardDom[0].clientWidth;
        var iHeight = mettingCardDom[0].clientHeight;
        console.log('视频会议窗口，最大化后，width:height = ', iWidth, ':', iHeight);
        if (iWidth < 800) {
          iWidth = 800;
          // 弹窗高度已调整为 600（头部50+画面区450+底部100）
          iHeight = 600;
          console.log('update width:height = ', iWidth, ':', iHeight);
        }
        if (this.player[`player${data.value.cid}`]) {          
          this.player[`player${data.value.cid}`].changeVideResolution({
            width: iWidth,
            height: iHeight,
          });
        }
      });
      // 点击查看与会者、关闭与会者
      const viewAttendeesOpen = document.getElementsByClassName(
        "ump-sdk-metting-viewAttendees-open"
      )[0];
      const viewAttendeesClose = document.getElementsByClassName(
        "ump-sdk-metting-viewAttendees-close"
      )[0];
      const AttendeesRightCard = document.getElementsByClassName(
        "ump-sdk-metting-right"
      )[0];
      const headerBox = document.getElementsByClassName(
        "ump-sdk-metting-headerInfo"
      )[0];
      this.metting.viewAttendeesTarget = false;
      $(".ump-sdk-metting-viewAttendees").click(() => {
        this.metting.viewAttendeesTarget = !this.metting.viewAttendeesTarget;
        if (this.metting.viewAttendeesTarget) {
          // 头部已改为流式布局自动铺满，无需手动设置宽度
          headerBox.style.width = "";
          AttendeesRightCard.style.display = "block";
          viewAttendeesOpen.style.display = "none";
          viewAttendeesClose.style.display = "block";
        } else {
          headerBox.style.width = "";
          AttendeesRightCard.style.display = "none";
          viewAttendeesOpen.style.display = "block";
          viewAttendeesClose.style.display = "none";
        }
      });
      // 复制会议信息
      $(
        ".ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-copy"
      ).click(() => {
        const infoValue = this.metting.infoMation?.value;
        const info = `${this.dict["Meeting_ID"]}${data.value.confId},${this.dict["Meeting_type"]}${this.dict["Video_meeting"]},${this.dict["Meeting_password"]}${infoValue?.passcode ?? ""},${this.dict["Access_number"]}${infoValue?.unifiedAccessCode ?? ""}`;
        var aux = document.createElement("input");
        aux.setAttribute("value", info);
        document.body.appendChild(aux);
        aux.select();
        document.execCommand("copy");
        document.body.removeChild(aux);
        this.showMessage("Copy_content_successfully", "success");
      });
      // 开启、关闭麦克风静音
      const audio = document.getElementsByClassName("ump-sdk-metting-audio")[0];
      const mute = document.getElementsByClassName("ump-sdk-metting-mute")[0];
      $(".ump-sdk-metting-Mic").click(() => {
        this.metting.MicTarget = this.metting.MicTarget;
        if (this.metting.MicTarget) {
          audio.style.display = "none";
          mute.style.display = "block";
          let param = {
            confId: data.value.confId,
            isMute: "true",
            number: this.isdn,
            callback: (res) => {
              // 回调处理：日志记录
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat(
                    `禁用（${this.isdn}）的麦克风` + JSON.stringify(res)
                  )
                );
              }
            },
          };
          cloudICP.dispatch.conf.muteConfMember(param);
        } else {
          audio.style.display = "block";
          mute.style.display = "none";
          let param = {
            confId: data.value.confId,
            isMute: "false",
            number: this.isdn,
            callback: (res) => {
              if (this.logCallback) {
                this.logCallback(
                  UMPSDK.logInfoFormat(
                    `启用（${this.isdn}）的麦克风` + JSON.stringify(res)
                  )
                );
              }
            },
          };
          console.log(param, "=========param============");
          cloudICP.dispatch.conf.muteConfMember(param);
        }
      });

      // 邀请与会者
      const requestsInput = document.getElementById(
        `ump-sdk-metting-requests-input-${data.value.caller}`
      );
      let requestsTarget = false;
      $(".ump-sdk-metting-requests").click(() => {
        requestsTarget = !requestsTarget;
        if (requestsTarget) {
          requestsInput.style.display = "block";
        } else {
          requestsInput.style.display = "none";
        }
      });
      $(".ump-sdk-metting-requests-input").blur(() => {
        requestsTarget = !requestsTarget;
        const requestsInput = document.getElementById(
          `ump-sdk-metting-requests-input-${data.value.caller}`
        );
        if (requestsTarget) {
          requestsInput.style.display = "block";
        } else {
          requestsInput.style.display = "none";
        }
        let requestsInputValue = requestsInput.value.split(","); // 获取邀请成员的数组
        let memberInfos = [];
        if (requestsInputValue.length == 0) {
          this.showMessage("enter_the_ISDN_number_invitee");
          return;
        }
        requestsInputValue.forEach((item) => {
          memberInfos.push({
            number: item,
            name: item,
            isCamera: "true",
            isWatchOnly: "false",
            h265: "true",
          });
        });
        let param = {
          confId: data.value.confId,
          memberInfos: memberInfos,
          callback: (res) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat(`邀请成员入会` + JSON.stringify(res))
              );
            }
          },
        };
        cloudICP.dispatch.conf.addConfMembers(param);
      });
      // 全场静音
      $(".ump-sdk-metting-right-userList-fotterAction-audience").click(() => {
        let dom = document.getElementById(
          "ump-sdk-metting-right-userList-fotterAction-audience"
        ); //根据Id获取元素
        this.metting.audience = !this.metting.audience;
        let param;
        if (this.metting.audience) {
          // 全场会议静音
          param = {
            confId: data.value.confId,
            isMute: "true",
            callback: (data) => {},
          };
          if (dom) {
            dom.innerText = this.dict["Unmute_all"];
          }
        } else {
          // 全场会议静音取消
          param = {
            confId: data.value.confId,
            isMute: "false",
            callback: (data) => {},
          };
          if (dom) {
            dom.innerText = this.dict["Silent_throughout_the_venue"];
          }
        }
        cloudICP.dispatch.conf.muteConf(param);
      });
      // 一键呼叫
      $(".ump-sdk-metting-right-userList-fotterAction-allcall").click(() => {
        this.metting.unJoinMetting.forEach((item) => {
          let param = {
            confId: data.value.confId,
            memberInfo: {
              number: item,
            },
            callback: (data) => {},
          };
          cloudICP.dispatch.conf.callConfMember(param);
        });
      });
      // 禁用麦克风
      $(document).on(
        "click",
        ".ump-sdk-metting-right-userList-MIC",
        function (e) {
          let dom = $(e.target);
          let isdn = dom.attr("isdn");
          let chair = dom.attr("chair");
          if (that.isdn === chair) {
            // 如果是主席才能使用此功能
            let param = {
              confId: data.value.confId,
              isMute: "false",
              number: isdn,
              callback: (data) => {},
            };
            cloudICP.dispatch.conf.muteConfMember(param);
          }
        }
      );
      $(document).on(
        "click",
        ".ump-sdk-metting-right-userList-talking",
        function (e) {
          let dom = $(e.target);
          let isdn = dom.attr("isdn");
          let chair = dom.attr("chair");
          if (that.isdn === chair) {
            // 如果是主席才能使用此功能
            let param = {
              confId: data.value.confId,
              isMute: "true",
              number: isdn,
              callback: (data) => {},
            };
            cloudICP.dispatch.conf.muteConfMember(param);
          }
        }
      );
      // 鼠标事件控制人员操作菜单组件显隐
      $(document).on(
        "mouseenter",
        ".ump-sdk-meeting-right-userList-menu",
        function (e) {
          let dom = $(e.target);
          let index = dom.attr("index");
          let menuDom = document.getElementsByClassName(
            "ump-sdk-metting-right-meetingContextMenu-box"
          )[index];
          if (menuDom) {
            menuDom.style.display = "block";
          }
        }
      );
      $(document).on(
        "mouseleave",
        ".ump-sdk-meeting-right-userList-menu",
        function (e) {
          let dom = $(e.target);
          let index = dom.attr("index");
          let menuDom = document.getElementsByClassName(
            "ump-sdk-metting-right-meetingContextMenu-box"
          )[index];
          if (menuDom) {
            menuDom.style.display = "none";
          }
        }
      );
      $(document).on(
        "mouseleave",
        ".ump-sdk-metting-right-meetingContextMenu-box",
        function (e) {
          let dom = $(e.target);
          let index = dom.attr("index");
          let menuDom = document.getElementsByClassName(
            "ump-sdk-metting-right-meetingContextMenu-box"
          )[index];
          if (menuDom) {
            menuDom.style.display = "none";
          }
        }
      );
      // 转让主席
      $(document).on(
        "click",
        ".ump-sdk-metting-right-meetingContextMenu-li-chairperson",
        function (e) {
          let dom = $(e.target);
          let isdn = dom.attr("isdn");
          /*遍历用户信息，查询转让对象的能力*/
          that.metting.userInfoList.map((item) => {
            if (item.isdn == isdn) {
              if (item.category == 0) {
                let param = {
                  confId: data.value.confId,
                  applier: isdn,
                  callback: (data) => {
                    that.logCallback(
                      UMPSDK.logInfoFormat("转让主席：" + JSON.stringify(data))
                    );
                  },
                };
                cloudICP.dispatch.conf.setChairman(param);
              } else {
                that.showMessage(
                  "chair_cannot_transferred_non_seat",
                  "warning",
                  null,
                  "targetID"
                );
              }
            }
          });
        }
      );
      // 重呼成员
      $(document).on(
        "click",
        ".ump-sdk-metting-right-meetingContextMenu-li-Recall",
        function (e) {
          let dom = $(e.target);
          let isdn = dom.attr("isdn");
          let param = {
            confId: data.value.confId,
            memberInfo: {
              number: isdn,
            },
            callback: () => {},
          };
          cloudICP.dispatch.conf.callConfMember(param);
        }
      );
      // 移除成员
      $(document).on(
        "click",
        ".ump-sdk-metting-right-meetingContextMenu-li-Remove",
        function (e) {
          let dom = $(e.target);
          let isdn = dom.attr("isdn");
          let param = {
            confId: data.value.confId,
            memberInfo: {
              number: isdn,
            },
            callback: () => {},
          };
          cloudICP.dispatch.conf.delConfMember(param);
        }
      );
      // 控制画面布局显隐
      $(".ump-sdk-metting-headerInfo-TimesBox-videoLayout-icon").click(() => {
        this.metting.layoutStatus = !this.metting.layoutStatus;
        let dom = document.getElementsByClassName(
          "ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout"
        )[0];
        if (this.metting.layoutStatus) {
          dom.style.display = "block";
        } else {
          dom.style.display = "none";
        }
      });
      // 设置画面布局
      $(
        ".ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-icon"
      ).click((e) => {
        let layuot = document.getElementsByClassName(
          "ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout"
        )[0];
        let dom = $(e.target);
        let type = dom.attr("type");
        this.metting.choseLayoutType = type; // 存储用户选择的画面布局模式,用于设置会场布局
        this.getGirdNum(type);
        this.getGridClassName(type);
        let numberList = [];
        let maxCount = null;
        if (typeof type === 'string') {
          let typeMatch = type.match(/^CP_(\d+)_\d+$/);
          if (typeMatch) {
            maxCount = parseInt(typeMatch[1], 10);
          }
        }
        this.metting.memberList.forEach((item) => {
          if (maxCount === null || numberList.length < maxCount) {
            numberList.push({ number: String(item.number) });
          }
        });
        let param = {
          confId: data.value.confId,
          mixPictureType: type,
          memberInfos: numberList,
          callback: () => {
            this.metting.layoutStatus = false;
            layuot.style.display = "none";
          },
        };
        console.log(param, "分屏被调用了");
        cloudICP.dispatch.conf.broadcastMixPicture(param);
      });
      // 打开设置会场布局弹窗
      $(".ump-sdk-metting-right-userList-fotterAction-setLayout").click(() => {
        const isPersonDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout-content-left-personBox-list"
        )[0];
        if (isPersonDom) return; // 判断节点是否已添加，避免节点重复
        const layoutDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout"
        )[0];
        layoutDom.style.display = "block";
        // 添加入会人员节点
        const personDom = $(`
         <div class="ump-sdk-meeting-layout-content-left-personBox-list">
           ${that.metting.memberList
             .map((item, index) => {
               return ` <div class="ump-sdk-meeting-layout-content-left-personBox-list-line">
                      <i class="ump-sdk-meeting-layout-content-left-personBox-list-line-icon"></i>
                      <span class="ump-sdk-meeting-layout-content-left-personBox-list-line-isdn" key="${index}" number="${item.number}">${item.number}</span>
                      </div>`;
             })
             .join("")}
         
         </div>
        `);
        // 布局网格容器
        const personDom2 = $(`
         <div style="${
           this.metting.style
         }" class="ump-sdk-meeting-layout-content-right-content-box gird-model-${
          that.metting.choseLayoutType
        }">
           ${that.metting.girdNum
             .map((item, index) => {
               return `<div class="ump-sdk-meeting-layout-content-right-content-cardmini  grid${index}
        id="ump-sdk-meeting-layout-content-right-content-card-${index}"></div>`;
             })
             .join("")}
         </div>
        `);
        $("#ump-sdk-meeting-layout-content-left-personBox").append(personDom);
        $(".ump-sdk-meeting-layout-content-right-content").append(personDom2);

        //已保存的
        console.log(
          that.metting.setPageGridPerson,
          "保存保存保存保存保存保存保存保存保存保存保存"
        );
        console.log(
          that.metting.setGridPerson,
          "页面渲染页面渲染页面渲染页面渲染页面渲染页面渲染页面渲染"
        );
        that.metting.setGridPerson = JSON.parse(
          JSON.stringify(that.metting.setPageGridPerson)
        );
        if (
          that.metting.setGridPerson &&
          that.metting.setGridPerson.length > 0
        ) {
          that.metting.setGridPerson.forEach((person, index) => {
            // 如果人员没有被添加过
            if (
              !document.getElementById(
                `ump-sdk-meeting-layout-content-left-personBox-list-line-${person}`
              )
            ) {
              let personCard = $(`
                <div class="ump-sdk-meeting-layout-content-left-personBox-list-line gridperson" id="ump-sdk-meeting-layout-content-left-personBox-list-line-${person}">
                  <div class="ump-sdk-meeting-layout-content-left-personBox-list-line-left">
                    <i class="ump-sdk-meeting-layout-content-left-personBox-list-line-icon"></i>
                    <span class="ump-sdk-meeting-layout-content-left-personBox-list-line-isdn" number="${person}">${person}</span>
                  </div>
                  <div class="ump-sdk-meeting-layout-content-right-content-cardmini-ESC" id="ump-sdk-meeting-layout-content-right-content-cardmini-ESC-${person}" number="${person}"></div>
                </div>
              `);

              // 将新节点插入到对应位置
              let gridIndex = that.metting.setGridPerson.indexOf(person);
              if (gridIndex === -1) {
                let emptySlotIndex = that.metting.setGridPerson.indexOf(0); // 查找空位
                if (emptySlotIndex !== -1) {
                  // 替换空位为当前人员
                  that.metting.setGridPerson[emptySlotIndex] = person;
                } else {
                  // 如果没有空位，直接添加
                  that.metting.setGridPerson.push(person);
                }
              }

              // 根据人员位置插入到对应的布局
              $(`.grid${gridIndex}`).append(personCard);

              // 设置布局背景图片容器
              let gridDom = document.getElementsByClassName(
                `grid${gridIndex}`
              )[0];
              // 设置布局背景图片容器的样式
              gridDom.style.backgroundSize = 0;
            } else {
              that.showMessage("person_already_in_layout", "error");
            }
          });
        }
      });
      // 关闭设置会场布局弹窗
      $(".ump-sdk-meeting-layout-header-ESC").click(() => {
        const layoutDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout"
        )[0];
        layoutDom.style.display = "none";
        const isPersonDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout-content-left-personBox-list"
        )[0];
        const layoutDomBox = document.getElementsByClassName(
          "ump-sdk-meeting-layout-content-right-content-box"
        )[0];
        isPersonDom.remove();
        layoutDomBox.remove();
        this.metting.setGridPerson = [];
      });
      $(".ump-sdk-meeting-layout-footer-cancel").click(() => {
        const layoutDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout"
        )[0];
        layoutDom.style.display = "none";
        const isPersonDom = document.getElementsByClassName(
          "ump-sdk-meeting-layout-content-left-personBox-list"
        )[0];
        const layoutDomBox = document.getElementsByClassName(
          "ump-sdk-meeting-layout-content-right-content-box"
        )[0];
        isPersonDom.remove();
        layoutDomBox.remove();
        this.metting.setGridPerson = [];
      });
      $(document).on(
        "dblclick",
        ".ump-sdk-meeting-layout-content-left-personBox-list-line-isdn",
        function (e) {
          let dom = $(e.target);
          let index = dom.attr("key");
          let number = dom.attr("number");
          // 布局添加的人员节点
          let personCrad =
            $(` <div class="ump-sdk-meeting-layout-content-left-personBox-list-line gridperson" id="ump-sdk-meeting-layout-content-left-personBox-list-line-${number}">
                      <div class="ump-sdk-meeting-layout-content-left-personBox-list-line-left"> 
                       <i class="ump-sdk-meeting-layout-content-left-personBox-list-line-icon"></i>
                       <span class="ump-sdk-meeting-layout-content-left-personBox-list-line-isdn" number="${number}">${number}</span>
                      </div>
                      <div class="ump-sdk-meeting-layout-content-right-content-cardmini-ESC" id="ump-sdk-meeting-layout-content-right-content-cardmini-ESC-${Number(
                        number
                      )}" number=${number}></div>
                      </div>`);
          if (
            that.metting.setGridPerson &&
            that.metting.setGridPerson.length > 0
          ) {
            let result = that.metting.setGridPerson.indexOf(Number(number));
            if (result === -1) {
              // 添加确认是否已存在
              let index = that.metting.setGridPerson.indexOf(0); // 确认上次操作是否删除了布局中的人员,删除操作会将原number变更为0
              if (index === -1) {
                that.metting.setGridPerson.push(Number(number));
              } else {
                // 未添加时，确认上次操作是否删除了布局中的人员，在空缺的布局中插入新数据
                that.metting.setGridPerson.splice(index, 1, Number(number));
              }
              $(
                `.grid${that.metting.setGridPerson.indexOf(Number(number))}`
              ).append(personCrad);
              // 布局背景图片容器
              let gridDom = document.getElementsByClassName(
                `grid${that.metting.setGridPerson.indexOf(Number(number))}`
              )[0];
              // 布局删除按钮
              gridDom.style.backgroundSize = 0;
            } else {
              that.showMessage("person_already_in_layout", "error");
            }
          } else {
            that.metting.setGridPerson.push(Number(number));
            $(
              `.grid${that.metting.setGridPerson.indexOf(Number(number))}`
            ).append(personCrad);
            // 布局背景图片容器
            let gridDom = document.getElementsByClassName(
              `grid${that.metting.setGridPerson.indexOf(Number(number))}`
            )[0];
            gridDom.style.backgroundSize = 0;
          }
          console.log(that.metting.setGridPerson);
        }
      );
      // 删除已布局人员
      $(document).on(
        "click",
        ".ump-sdk-meeting-layout-content-right-content-cardmini-ESC",
        function (e) {
          let dom = $(e.target);
          let number = dom.attr("number");
          let gridPerson = document.getElementById(
            `ump-sdk-meeting-layout-content-left-personBox-list-line-${Number(
              number
            )}`
          );
          let gridDom = document.getElementsByClassName(
            `grid${that.metting.setGridPerson.indexOf(Number(number))}`
          )[0];
          gridPerson.remove();
          gridDom.style.backgroundSize = "16px";
          let index = that.metting.setGridPerson.indexOf(Number(number));
          // that.metting.setGridPerson.splice(index, 1, 0);
          that.metting.setGridPerson = that.metting.setGridPerson.filter(
            (v) => v != number
          );
          console.log(
            that.metting.setGridPerson,
            "===========that.metting.setGridPerson============"
          );
        }
      );
      // 一键清空
      $(`.ump-sdk-meeting-layout-content-right-header-clear`).click(() => {
        that.metting.setGridPerson.forEach((item) => {
          let gridPerson = document.getElementById(
            `ump-sdk-meeting-layout-content-left-personBox-list-line-${Number(
              item
            )}`
          );
          let gridDom = document.getElementsByClassName(
            `grid${that.metting.setGridPerson.indexOf(Number(item))}`
          )[0];
          gridDom.style.backgroundSize = "16px";
          gridPerson.remove();
        });
        that.metting.setGridPerson = [];
      });
      // 启用会场布局
      $(document).on(
        "click",
        ".ump-sdk-meeting-layout-footer-sure",
        function (e) {
          let numberList = [];
          that.metting.setGridPerson.forEach((item) => {
            numberList.push({ number: String(item) });
          });
          let param = {
            confId: data.value.confId,
            mixPictureType: that.metting.choseLayoutType,
            memberInfos: numberList,
            callback: () => {
              // 移除添加的自定义容器
              const layoutDom = document.getElementsByClassName(
                "ump-sdk-meeting-layout"
              )[0];
              layoutDom.style.display = "none";
              const isPersonDom = document.getElementsByClassName(
                "ump-sdk-meeting-layout-content-left-personBox-list"
              )[0];
              const layoutDomBox = document.getElementsByClassName(
                "ump-sdk-meeting-layout-content-right-content-box"
              )[0];
              isPersonDom.remove();
              layoutDomBox.remove();
            },
          };
          console.log(param, "画面布局被调用了");
          cloudICP.dispatch.conf.broadcastMixPicture(param);
          that.metting.setPageGridPerson = that.metting.setGridPerson;
        }
      );
    }
    // gis
    initGis() {
      // gis订阅
      this.gis.subscribeGIS = (isdnList) => {
        let uelist = [];
        isdnList.forEach((isdn) => {
          uelist.push({ isdn: isdn });
        });
        const params = {
          uelist: uelist,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("订阅GIS" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.gis.subscribeGIS(params);
      };
      // 查询终端历史轨迹
      this.gis.queryTrack = (
        ueid,
        begintime,
        endtime,
        offset,
        limit,
        policy,
        maxnum
      ) => {
        if (!ueid) {
          this.showMessage("enter_item_text", "warning");
          return;
        }
        let begin, end;
        if (begintime) {
          begin = this.convertDateToYYYYMMDDHHMMSS(begintime);
        } else {
          this.showMessage("Please_enter_the_start_time", "warning");
          return;
        }
        if (endtime) {
          end = this.convertDateToYYYYMMDDHHMMSS(endtime);
        } else {
          this.showMessage("Please_enter_the_end_time", "warning");
          return;
        }
        const days = Math.floor(
          (new Date(endtime).getTime() - new Date(begintime).getTime()) /
            (1000 * 60 * 60 * 24)
        );
        if (days > 7) {
          this.showMessage("exceed_7_days", "warning");
          return;
        }
        const params = {
          ueid: ueid,
          begintime: begin,
          endtime: end,
          offset: offset,
          limit: limit,
          policy: policy,
          maxnum: maxnum,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询GIS轨迹" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.query.queryGISTrack(params);
      };
    }
    convertDateToYYYYMMDDHHMMSS(dateString) {
      const date = new Date(dateString);
      const year = date.getFullYear();
      const month = ("0" + (date.getMonth() + 1)).slice(-2);
      const day = ("0" + date.getDate()).slice(-2);
      const hours = ("0" + date.getHours()).slice(-2);
      const minutes = ("0" + date.getMinutes()).slice(-2);
      const seconds = ("0" + date.getSeconds()).slice(-2);
      return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
    }
    // 订阅用户
    initSubscribeUserStatus() {
      this.subscribe.userStatus = (isdnList) => {
        let reslist = [];
        isdnList.forEach((i) => reslist.push({ isdn: i }));
        const params = {
          reslist: reslist,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询用户状态" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.voice.subscribeUserStatus(params);
      };
    }
    // 群组
    initQueryGroup() {
      // 查询群组
      this.group.queryList = (offset, limit, category) => {
        const params = {
          offset: offset,
          limit: limit,
          category: category,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询群组" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.query.queryTalkingGroupV1(params);
      };
      // 查询群组成员
      this.group.queryMembers = (grpid, offset, limit) => {
        const params = {
          grpid: grpid,
          offset: offset,
          limit: limit,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询群组成员" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.query.queryTalkingGroupMembersV1(params);
      };
    }
    // 部门
    initDepartment() {
      this.department.queryList = (name) => {
        const params = {
          name: name,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询部门" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.query.queryDepartmentList(params);
      };
      this.department.queryMembers = (offset, limit, category) => {
        const params = {
          offset: offset,
          limit: limit,
          category: category,
          callback: (rsp) => {
            if (this.logCallback) {
              this.logCallback(
                UMPSDK.logInfoFormat("查询部门" + JSON.stringify(rsp))
              );
            }
          },
        };
        cloudICP.dispatch.query.queryUserListV1(params);
      };
    }
    initIcp() {
      this.icp.getCloudICP = (parmar) => {
        parmar.callback({
          cloudICP: cloudICP,
        });
      };
    }
  }
  UMPSDK.eventList = [];
  window.UMPSDK = UMPSDK;
  window.ICPUISDK = UMPSDK;
})();
