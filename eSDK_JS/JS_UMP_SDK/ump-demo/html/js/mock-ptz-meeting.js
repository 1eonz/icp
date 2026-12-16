/**
 * ============================================================
 *  PTZ 云台面板 & 会议弹窗 独立 Mock 文件（仅供测试使用）
 * ------------------------------------------------------------
 *  用途：
 *     dev 环境无法真实触发 PTZ 面板与会话弹窗时，用本文件静态渲染
 *     DOM，便于联调 `ump.ui.setStyle` 对这两个组件的样式配置。
 *
 *  使用方式（在浏览器控制台调用，需先初始化 SDK 得到 ump 实例）：
 *     umpMock.showPTZ("1363001");        // 显示 PTZ 面板
 *     umpMock.showMeeting("conf-001");   // 显示会议弹窗
 *     umpMock.closePTZ("1363001");       // 关闭指定 PTZ 面板
 *     umpMock.closeMeeting("conf-001");  // 关闭指定会议弹窗
 *     umpMock.closeAll();                // 关闭全部 mock 弹窗
 *
 *  样式配置（与真实组件一致，走 UIManager 预设）：
 *     ump.ui.setStyle("ptz-wrap[0]", { position: "top-right", offsetX: 100, offsetY: 100 });
 *     ump.ui.setStyle("ump-sdk-metting-out-dialog[0]", {
 *       position: "top-center", offsetX: 0, offsetY: 20,
 *       width: "900px", height: "560px", bgColor: "#044069"
 *     });
 *
 *  移除方式：
 *     测试完成后，删除本文件，并在 index.html 中移除对应 <script> 引入即可。
 * ============================================================
 */
(function (global) {
  "use strict";

  // mock 实例内部状态（与 UIManager 的实例注册绑定）
  const mockState = {
    ptz: {},      // { cid: { index, dom } }
    meeting: {},  // { confId: { index, dom } }
  };

  // 会议「画面布局」选项（与真实 SDK 的 metting.layoutType 结构保持一致）
  const layoutTypeList = [
    { id: 0, icon: "layout-one", type: "1", name: "单画面", nameEn: "Single" },
    { id: 1, icon: "layout-two", type: "2", name: "两画面", nameEn: "Dual" },
    { id: 2, icon: "layout-four", type: "4", name: "四画面", nameEn: "Quad" },
    { id: 3, icon: "layout-nine", type: "9", name: "九画面", nameEn: "Nine" },
  ];

  /**
   * 校验 ump 实例是否存在（样式注册依赖 ump.ui / UIManager）
   */
  function getUmp() {
    if (!global.ump) {
      console.warn("[umpMock] 请先初始化 SDK 得到全局 ump 实例后，再调用 mock 方法");
      return null;
    }
    return global.ump;
  }

  /**
   * 构造 PTZ 面板 DOM（复用真实 ptz-control-wrap 结构，静态展示）
   */
  function buildPTZDom(ump, cid) {
    const index = ump.ui._registerInstance("ptz-wrap", cid, null);
    const cfg = ump.ui._getMultiConfig("ptz-wrap", index);

    const dom = $(`
      <div class="ptz-control-wrap" id="ump-mock-ptz-${cid}" data-ui-index="${index}"
           data-ui-id="ptz-wrap[${index}]"
           style="position:fixed;display:block;z-index:9999">
        <div class="ump-mock-ptz-title">
          <span>PTZ 云台控制（Mock）</span>
          <span class="ump-mock-ptz-close" id="ump-mock-ptz-close-${cid}">×</span>
        </div>
        <div class="ptz-dial-container">
          <div class="ptz-dial" id="ptz-dial-${cid}">
            <div class="ptz-dial-ring"></div>
            <div class="ptz-dir-grid">
              <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="up_left"    data-dir="up_left"    title="左上"><span class="ptz-arrow" style="transform:rotate(225deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="tilt_up"    data-dir="up"         title="上"><span class="ptz-arrow" style="transform:rotate(270deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="up_right"   data-dir="up_right"   title="右上"><span class="ptz-arrow" style="transform:rotate(315deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="pan_left"   data-dir="left"       title="左"><span class="ptz-arrow" style="transform:rotate(180deg)">▶</span></button>
              <button class="ptz-btn ptz-center-btn" id="ptz-center-${cid}" title="停止"><div class="ptz-center-dot"></div></button>
              <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="pan_right"  data-dir="right"      title="右"><span class="ptz-arrow" style="transform:rotate(0deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="down_left"  data-dir="down_left"  title="左下"><span class="ptz-arrow" style="transform:rotate(135deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-cardinal" data-cmd="tilt_down"  data-dir="down"       title="下"><span class="ptz-arrow" style="transform:rotate(90deg)">▶</span></button>
              <button class="ptz-btn ptz-dir-btn ptz-corner"   data-cmd="down_right" data-dir="down_right" title="右下"><span class="ptz-arrow" style="transform:rotate(45deg)">▶</span></button>
            </div>
          </div>
          <div class="ptz-speed-wrap">
            <span class="ptz-speed-label">速度</span>
            <input class="ptz-speed-slider" id="ptz-speed-${cid}" type="range" min="${cfg.speedMin}" max="${cfg.speedMax}" value="${cfg.speedDefault}"/>
            <span class="ptz-speed-val" id="ptz-speed-val-${cid}">${cfg.speedDefault}</span>
          </div>
        </div>
        <div class="ptz-zoom-wrap">
          <button class="ptz-btn ptz-zoom-btn" data-cmd="zoom_in"  data-dir="zoom_in"  title="放大">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </button>
          <div class="ptz-zoom-track">
            <div class="ptz-zoom-track-fill" id="ptz-zoom-fill-${cid}" style="height:${cfg.zoomTrackFillHeight}"></div>
          </div>
          <button class="ptz-btn ptz-zoom-btn" data-cmd="zoom_out" data-dir="zoom_out" title="缩小">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </button>
        </div>
      </div>
    `);

    // 更新 UIManager 实例的 DOM 引用，使 setStyle 实时刷新能命中
    const instance = ump.ui._findInstance("ptz-wrap", index);
    if (instance) {
      instance.dom = dom;
    }
    // 创建后统一走 _applyCssToDom 应用完整配置（位置/尺寸/外观/attrs 等），
    // 与真实组件创建路径保持一致；事后 setStyle 走的是同一条路径，行为完全对等
    ump.ui._applyCssToDom(dom, `ptz-wrap[${index}]`, cfg, { skipPosition: false });
    return dom;
  }

  /**
   * 构造会议弹窗 DOM（还原标题栏 / 画面区 / 底部操作栏 / 右侧与会者 / 会场布局子弹窗）
   */
  function buildMeetingDom(ump, confId) {
    const index = ump.ui._registerInstance(
      "ump-sdk-metting-out-dialog",
      confId,
      null
    );
    const cfg = ump.ui._getMultiConfig("ump-sdk-metting-out-dialog", index);
    const bgColor = cfg.bgColor || cfg.bgColorFallback;

    // 画面布局选项 DOM
    const layoutLis = layoutTypeList
      .map(
        (item) => `
          <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-li ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-li-${item.icon}">
            <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-icon ${item.icon}" type="${item.type}"></div>
            <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-typeName">${item.name}</div>
          </div>`
      )
      .join("");

    const dom = $(`
      <div class="ump-sdk ump-sdk-metting-card" id="ump-sdk-metting-out-dialog-${confId}"
           data-ui-index="${index}" data-ui-id="ump-sdk-metting-out-dialog[${index}]"
           style="position:fixed;z-index:9999">
        <div style="background:${bgColor};border-color:${cfg.borderColor}" class="ump-sdk-metting-headerInfo">
          <div class="ump-sdk-metting-headerInfo-userCreate">
            <span class="ump-sdk-metting-headerInfo-userCreate-title">${confId}<span> 创建会议（Mock）</span></span>
            <span class="ump-sdk-metting-headerInfo-userCreate-info" id="ump-sdk-metting-headerInfo-userCreate-info-${confId}"></span>
            <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard" style="display:none">
              <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo">
                <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">会议信息：</span>
                <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-copy"></span>
              </div>
              <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetID">
                <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">会议ID：</span>
                <span>${confId}</span>
              </div>
              <div class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetType">
                <span class="ump-sdk-metting-headerInfo-userCreate-info-showCard-meetInfo-label">会议类型：</span>
                <span>视频会议</span>
              </div>
            </div>
          </div>
          <div class="ump-sdk-metting-headerInfo-TimesBox">
            <div class="ump-sdk-metting-headerInfo-TimesBox-meetStart">会议已开始：</div>
            <div class="ump-sdk-metting-headerInfo-TimesBox-timeNow" data-time="0">00:00:00</div>
            <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout" id="ump-sdk-metting-headerInfo-TimesBox-videoLayout-grad">
              <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-icon"></div>
              <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-set">画面布局</div>
              <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout">
                <div class="ump-sdk-metting-headerInfo-TimesBox-videoLayout-setLayout-ul">${layoutLis}</div>
              </div>
            </div>
          </div>
          <div class="ump-sdk-metting-headerInfo-ActionsBox">
            <div class="ump-sdk-metting-headerInfo-ActionsBox-square" id="ump-sdk-metting-headerInfo-ActionsBox-square"></div>
            <div class="ump-sdk-metting-headerInfo-ActionsBox-not-square" id="ump-sdk-metting-headerInfo-ActionsBox-not-square"></div>
            <div class="ump-sdk-metting-headerInfo-ActionsBox-close" id="ump-mock-metting-close-${confId}"></div>
          </div>
        </div>
        <div style="background:${bgColor};border-color:${cfg.borderColor}" class="ump-sdk-metting-player" id="ump-sdk-metting-player">
          <div class="ump-mock-player-placeholder">视频画面区（Mock，无真实视频流）</div>
        </div>
        <div style="background:${bgColor};border-color:${cfg.borderColor}" class="ump-sdk-metting-footerActive">
          <div class="ump-sdk-metting-box">
            <div class="ump-sdk-metting-Mic">
              <div class="ump-sdk-metting-audio"></div>
              <div class="ump-sdk-metting-mute"></div>
              <div class="ump-sdk-metting-text">静音</div>
            </div>
            <div class="ump-sdk-metting-requests">
              <div class="ump-sdk-metting-requestsimg"></div>
              <div class="ump-sdk-metting-text">邀请</div>
            </div>
            <div class="ump-sdk-metting-viewAttendees">
              <div class="ump-sdk-metting-viewAttendees-img"></div>
              <div class="ump-sdk-metting-text ump-sdk-metting-viewAttendees-open">查看与会者</div>
              <div class="ump-sdk-metting-text ump-sdk-metting-viewAttendees-close">关闭与会者</div>
            </div>
          </div>
          <button class="ump-sdk-metting-endConference" id="ump-mock-metting-end-${confId}">结束会议</button>
        </div>
        <div style="background:${bgColor};border-color:${cfg.borderColor}" class="ump-sdk-metting-right">
          <div class="ump-sdk-metting-right-participant">与会者（<span id="ump-sdk-metting-right-participant-online">1</span>/<span id="ump-sdk-metting-right-participant-totle">3</span>）</div>
          <div class="ump-sdk-metting-right-userList">
            <div class="ump-sdk-metting-right-userList-top" id="ump-sdk-metting-right-userList-top">
              <div class="ump-sdk-metting-right-userList-icon"></div>
              <div class="ump-sdk-metting-right-userList-Emcee ump-sdk-metting-right-userList-Emcee-1"><span class="ump-sdk-metting-right-user-Emcee-1"></span><span class="ump-sdk-metting-right-userList-Emcee-name" title="主持人">主持人</span></div>
            </div>
            <div class="ump-sdk-metting-right-userList-otherUser" id="ump-sdk-metting-right-userList-otherUser">
              <div class="ump-sdk-metting-right-userList-icon"></div>
              <div class="ump-sdk-metting-right-userList-Emcee ump-sdk-metting-right-userList-Emcee-2"><span class="ump-sdk-metting-right-user-Emcee-2"></span><span class="ump-sdk-metting-right-userList-Emcee-name" title="成员A">成员A</span></div>
            </div>
            <div class="ump-sdk-metting-right-userList-fotterAction">
              <div class="ump-sdk-metting-right-userList-fotterAction-audience">全场静音</div>
              <div class="ump-sdk-metting-right-userList-fotterAction-allcall">一键呼叫</div>
              <div class="ump-sdk-metting-right-userList-fotterAction-setLayout">会场布局</div>
            </div>
          </div>
        </div>
        <div style="background:${bgColor};border-color:${cfg.borderColor};display:none" class="ump-sdk-meeting-layout">
          <div class="ump-sdk-meeting-layout-header">
            <div class="ump-sdk-meeting-layout-header-title">会场设置</div>
            <div class="ump-sdk-meeting-layout-header-ESC"></div>
          </div>
          <div class="ump-sdk-meeting-layout-content">
            <div class="ump-sdk-meeting-layout-content-left">
              <div class="ump-sdk-meeting-layout-content-left-title">与会成员列表</div>
              <div class="ump-sdk-meeting-layout-content-left-personBox" id="ump-sdk-meeting-layout-content-left-personBox">
                <div class="ump-sdk-meeting-layout-content-left-personBox-list">
                  <div class="ump-sdk-meeting-layout-content-left-personBox-list-line">
                    <div class="ump-sdk-meeting-layout-content-left-personBox-list-line-left">
                      <div class="ump-sdk-meeting-layout-content-left-personBox-list-line-icon"></div>
                      <div class="ump-sdk-meeting-layout-content-left-personBox-list-line-isdn">主持人</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div class="ump-sdk-meeting-layout-content-middle">
              <div class="ump-sdk-meeting-layout-content-middle-iconbox">
                <div class="ump-sdk-meeting-layout-content-middle-iconbox-num1"></div>
                <div class="ump-sdk-meeting-layout-content-middle-iconbox-num2"></div>
              </div>
            </div>
            <div class="ump-sdk-meeting-layout-content-right">
              <div class="ump-sdk-meeting-layout-content-right-header">
                <div class="ump-sdk-meeting-layout-content-right-header-title">会场布局预案</div>
                <div class="ump-sdk-meeting-layout-content-right-header-clear">一键清空</div>
              </div>
              <div class="ump-sdk-meeting-layout-content-right-content" id="ump-sdk-meeting-layout-content-right-content"></div>
            </div>
          </div>
          <div class="ump-sdk-meeting-layout-footer">
            <div class="ump-sdk-meeting-layout-footer-cancel">取消</div>
            <div class="ump-sdk-meeting-layout-footer-sure">确定</div>
          </div>
        </div>
      </div>
    `);

    // 更新 UIManager 实例的 DOM 引用，使 setStyle 实时刷新能命中
    const instance = ump.ui._findInstance(
      "ump-sdk-metting-out-dialog",
      index
    );
    if (instance) {
      instance.dom = dom;
    }
    // 创建后统一走 _applyCssToDom 应用完整配置（位置/尺寸/外观/attrs 等），
    // 与真实组件创建路径保持一致；事后 setStyle 走的是同一条路径，行为完全对等
    ump.ui._applyCssToDom(dom, `ump-sdk-metting-out-dialog[${index}]`, cfg, { skipPosition: false });
    return dom;
  }

  /**
   * 注入 mock 专属的少量样式（标题栏 / 关闭按钮 / 画面占位）
   */
  function injectMockCSS() {
    if (document.getElementById("ump-mock-style")) return;
    const style = document.createElement("style");
    style.id = "ump-mock-style";
    style.textContent = `
      .ump-mock-ptz-title {
        display:flex;align-items:center;justify-content:space-between;
        padding:4px 8px;font-size:12px;color:#fff;background:rgba(0,0,0,.35);
        border-radius:4px 4px 0 0;margin-bottom:6px;user-select:none;
      }
      .ump-mock-ptz-close, .ump-sdk-metting-headerInfo-ActionsBox-close {
        cursor:pointer;opacity:.9;
      }
      .ump-mock-ptz-close:hover, .ump-sdk-metting-headerInfo-ActionsBox-close:hover { opacity:1; }
      .ump-mock-player-placeholder {
        display:flex;align-items:center;justify-content:center;
        width:100%;height:100%;color:rgba(255,255,255,.6);font-size:14px;
      }
    `;
    document.head.appendChild(style);
  }

  const umpMock = {
    /**
     * 显示 PTZ 云台面板（静态 Mock）
     * @param {string} cid 摄像头标识
     */
    showPTZ(cid) {
      const ump = getUmp();
      if (!ump) return;
      if (!cid) {
        console.warn("[umpMock] showPTZ 需要传入 cid");
        return;
      }
      // 已存在则直接置顶，避免重复注册
      if (mockState.ptz[cid]) {
        mockState.ptz[cid].dom.show();
        return;
      }
      injectMockCSS();
      const dom = buildPTZDom(ump, cid);
      $("body").append(dom);
      mockState.ptz[cid] = { dom };
      // 关闭按钮
      dom.find(`#ump-mock-ptz-close-${cid}`).on("click", () => {
        umpMock.closePTZ(cid);
      });
      // 速度滑块联动
      dom.find(`#ptz-speed-${cid}`).on("input", (e) => {
        dom.find(`#ptz-speed-val-${cid}`).text(e.target.value);
      });
      console.log(`[umpMock] 已显示 PTZ 面板：ptz-wrap[${dom.attr("data-ui-index")}]`);
    },

    /**
     * 关闭 PTZ 面板（注销 UIManager 实例，释放索引）
     * @param {string} cid 摄像头标识
     */
    closePTZ(cid) {
      const st = mockState.ptz[cid];
      if (!st) return;
      const ump = getUmp();
      if (ump) {
        const idx = st.dom.attr("data-ui-index");
        if (idx !== undefined) {
          ump.ui._unregisterInstance("ptz-wrap", parseInt(idx, 10));
        }
      }
      st.dom.remove();
      delete mockState.ptz[cid];
    },

    /**
     * 显示会议弹窗（静态 Mock）
     * @param {string} confId 会议 ID
     */
    showMeeting(confId) {
      const ump = getUmp();
      if (!ump) return;
      if (!confId) {
        console.warn("[umpMock] showMeeting 需要传入 confId");
        return;
      }
      if (mockState.meeting[confId]) {
        mockState.meeting[confId].dom.show();
        return;
      }
      injectMockCSS();
      const dom = buildMeetingDom(ump, confId);
      $("body").append(dom);
      mockState.meeting[confId] = { dom };
      // 关闭按钮 / 结束会议
      dom.find(`#ump-mock-metting-close-${confId}`).on("click", () => {
        umpMock.closeMeeting(confId);
      });
      dom.find(`#ump-mock-metting-end-${confId}`).on("click", () => {
        umpMock.closeMeeting(confId);
      });
      // 会议详情下拉
      dom.find(`#ump-sdk-metting-headerInfo-userCreate-info-${confId}`).on("click", () => {
        const card = dom.find(".ump-sdk-metting-headerInfo-userCreate-info-showCard");
        card.toggle();
      });
      // 会场布局开关
      dom.find(".ump-sdk-metting-right-userList-fotterAction-setLayout").on("click", () => {
        dom.find(".ump-sdk-meeting-layout").toggle();
      });
      dom.find(".ump-sdk-meeting-layout-header-ESC, .ump-sdk-meeting-layout-footer-cancel").on("click", () => {
        dom.find(".ump-sdk-meeting-layout").hide();
      });
      console.log(`[umpMock] 已显示会议弹窗：ump-sdk-metting-out-dialog[${dom.attr("data-ui-index")}]`);
    },

    /**
     * 关闭会议弹窗（注销 UIManager 实例，释放索引）
     * @param {string} confId 会议 ID
     */
    closeMeeting(confId) {
      const st = mockState.meeting[confId];
      if (!st) return;
      const ump = getUmp();
      if (ump) {
        const idx = st.dom.attr("data-ui-index");
        if (idx !== undefined) {
          ump.ui._unregisterInstance("ump-sdk-metting-out-dialog", parseInt(idx, 10));
        }
      }
      st.dom.remove();
      delete mockState.meeting[confId];
    },

    /** 关闭所有 mock 弹窗 */
    closeAll() {
      Object.keys(mockState.ptz).forEach((cid) => umpMock.closePTZ(cid));
      Object.keys(mockState.meeting).forEach((confId) => umpMock.closeMeeting(confId));
    },
  };

  // 暴露到全局，便于浏览器控制台调用
  global.umpMock = umpMock;
})(window);