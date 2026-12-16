/**
 * mock-meeting.js —— 本地 Mock 发起视频会议
 *
 * 背景：本地环境无法连通真实会议服务时，通过模拟服务器事件通知，
 * 让会议组件走真实代码链路被创建出来，便于本地调试验证 UI / i18n。
 *
 * 使用方式：
 *   mockMeeting.start()   发起 mock 会议（打开会议组件 + 模拟与会者列表）
 *   mockMeeting.stop()    结束 mock 会议（移除组件 + 清理计时器）
 *   mockMeeting.start({ members: [...], confId: "xxx" })  可自定义数据
 *
 * 实现原理：
 *   1. 优先复用 ICPSDK 全局 funcMap 中已注册的事件回调（SDK 初始化成功后存在），
 *      依次触发 OnCreateConfSuccess → OnConfConnect(3003) → OnConfStatusNotify(0)，
 *      与真实服务器下发通知走完全相同的 SDK 代码路径；
 *   2. SDK 未初始化（funcMap 中无回调）时，降级为直调 UMP 实例内部方法，
 *      会议弹窗可正常打开，与会者列表为简化渲染（无静音等交互绑定）。
 *
 * 页面加载后左下角会出现"发起Mock会议"悬浮按钮，点击即可切换开始/结束。
 */
(function () {
  "use strict";

  // 默认模拟数据 -------------------------------------------------------------
  function defaultMembers(self) {
    return [
      { number: self, name: "本端用户", participantStatus: "Connected", isMute: 0 },
      { number: "1002", name: "张三", participantStatus: "Connected", isMute: 0 },
      { number: "1003", name: "李四", participantStatus: "Connected", isMute: 1 },
      { number: "1004", name: "王五", participantStatus: "Disconnected", isMute: 0 },
    ];
  }

  function findUmp() {
    // index.html 中 ump 为 let 声明（全局词法绑定，不在 window 上），两种方式都尝试
    try {
      if (typeof ump !== "undefined" && ump) return ump;
    } catch (e) { /* ump 未声明时忽略 */ }
    return window.ump || null;
  }

  // 触发 ICPSDK 已注册的事件回调，返回是否命中
  function fire(eventType, eventName, payload) {
    var fn = window.funcMap && window.funcMap[eventType + eventName];
    if (typeof fn === "function") {
      fn(payload);
      return true;
    }
    return false;
  }

  function state() {
    return mockMeeting._state;
  }

  // 兜底模式：简化渲染与会者列表（复用与 OnConfStatusNotify 相同的 DOM 结构）
  function renderMembersFallback(ump, members, chair) {
    var $box = window.jQuery ? jQuery("#ump-sdk-metting-right-userList-otherUser") : null;
    jQuery(".ump-sdk-metting-right-userList-top").remove();
    ump.metting.memberList = members.filter(function (m) {
      return m.participantStatus === "Connected";
    });
    members.forEach(function (item) {
      var Dom = jQuery(
        '<div class="ump-sdk-metting-right-userList-top">' +
          '<div class="ump-sdk-metting-right-userList-icon"></div>' +
          '<div class="ump-sdk-metting-right-userList-Emcee ump-sdk-metting-right-userList-Emcee-' + item.number + '">' +
          '<span class="ump-sdk-metting-right-user-Emcee-' + item.number + '">' + (ump.dict["Host"] || "主持人") + '</span>' +
          '<div style="display:flex"><span class="ump-sdk-metting-right-userList-Emcee-name" title="' + (item.name || item.number) + '">' + (item.name || item.number) + '</span>（<span class="ump-sdk-metting-right-userList-Emcee-isdn">' + item.number + '</span>）</div></div>' +
          '<div class="ump-sdk-metting-right-userList-Horne ump-sdk-metting-right-userList-Horne-' + item.number + '"></div>' +
          '<div class="ump-sdk-metting-right-userList-MIC ump-sdk-metting-right-userList-MIC-' + item.number + '" isdn="' + item.number + '" data-i18n-title="Unmute"></div>' +
          '<div class="ump-sdk-metting-right-userList-talking ump-sdk-metting-right-userList-talking-' + item.number + '" isdn="' + item.number + '" data-i18n-title="Mute"></div>' +
          '<div class="ump-sdk-metting-right-userList-unconnected ump-sdk-metting-right-userList-unconnected-' + item.number + '" data-i18n-title="Member_left"></div>' +
          "</div>"
      );
      if ($box && $box.length) {
        $box.append(Dom);
      }
      var Emcee = document.getElementsByClassName("ump-sdk-metting-right-user-Emcee-" + item.number)[0];
      if (Emcee) Emcee.style.display = item.number === chair ? "block" : "none";
      var MIC = document.getElementsByClassName("ump-sdk-metting-right-userList-MIC-" + item.number)[0];
      var talking = document.getElementsByClassName("ump-sdk-metting-right-userList-talking-" + item.number)[0];
      if (MIC && talking) {
        if (item.participantStatus === "Disconnected") {
          MIC.style.display = "none";
          talking.style.display = "none";
        } else if (item.isMute == 1) {
          MIC.style.display = "block";
          talking.style.display = "none";
        } else {
          MIC.style.display = "none";
          talking.style.display = "block";
        }
      }
      var unconnected = document.getElementsByClassName("ump-sdk-metting-right-userList-unconnected-" + item.number)[0];
      if (unconnected) {
        unconnected.style.display = item.participantStatus === "Disconnected" ? "block" : "none";
      }
    });
    var online = members.filter(function (m) { return m.participantStatus === "Connected"; }).length;
    var onlineDom = document.getElementById("ump-sdk-metting-right-participant-online");
    var totalDom = document.getElementById("ump-sdk-metting-right-participant-totle");
    if (onlineDom) onlineDom.innerText = online;
    if (totalDom) totalDom.innerText = members.length;
    var btnDom = document.getElementById("ump-sdk-metting-endConference");
    if (btnDom) btnDom.innerText = chair === ump.isdn ? "结束会议" : "离开会议";
  }

  // 启动 mock 会议 -----------------------------------------------------------
  function start(opts) {
    opts = opts || {};
    var ump = findUmp();
    if (!ump) {
      console.error("[mockMeeting] 未找到 window.ump 实例，请先完成 SDK 初始化");
      return;
    }
    if (state()) {
      console.warn("[mockMeeting] mock 会议进行中，请先调用 mockMeeting.stop()");
      return;
    }
    if (document.querySelector(".ump-sdk-metting-card")) {
      console.warn("[mockMeeting] 页面已存在会议组件，不再重复发起");
      return;
    }

    var confId = opts.confId || "9" + String(Date.now()).slice(-8);
    var cid = opts.cid || "mock-" + String(Date.now()).slice(-6);
    var self = ump.isdn || "1001";
    var members = (opts.members && opts.members.length ? opts.members : defaultMembers(self));
    var chair = (opts.chair || members[0].number || self);

    // OnConfConnect 回调会写会议历史记录，确保 localStorage 键存在
    ["meetingHistory", "phoneHistory"].forEach(function (key) {
      if (!localStorage.getItem(key)) localStorage.setItem(key, "[]");
    });

    // 与真实服务器通知一致的数据结构
    var createData = {
      eventName: "OnCreateConfSuccess",
      rsp: "0",
      value: {
        confId: confId,
        passcode: opts.passcode || "123456",
        unifiedAccessCode: opts.unifiedAccessCode || "+8675512345678",
      },
    };
    var connectData = {
      eventName: "OnConfConnect",
      rsp: "3003", // 视频呼出会议通话事件 → openMettingDialog
      value: {
        cid: cid,
        confId: confId,
        caller: opts.caller || self,
        callee: "",
        calltype: "",
        isVideo: "true",
      },
    };
    var statusData = {
      eventName: "OnConfStatusNotify",
      rsp: "0",
      value: {
        confId: confId,
        confMembersStatus: members,
        confStatus: { chair: chair },
      },
    };

    // 优先走真实事件链路（SDK 已初始化并注册事件）
    var chained =
      fire("PhoneConfNotify", "OnCreateConfSuccess", createData) &&
      fire("PhoneConfNotify", "OnConfConnect", connectData);

    if (chained) {
      fire("PhoneConfNotify", "OnConfStatusNotify", statusData);
      console.log("[mockMeeting] 已通过真实事件链路打开会议组件，confId =", confId);
    } else {
      // 兜底：SDK 未初始化，直调内部方法
      console.warn("[mockMeeting] SDK 事件未注册（可能未初始化），降级为直调模式，与会者列表为简化渲染");
      ump.metting.infoMation = createData;
      if (!ump.metting.style) ump.metting.style = {};
      ump.metting.isJoin = true;
      ump.openMettingDialog(connectData, ump.metting.style);
      renderMembersFallback(ump, members, chair);
    }

    mockMeeting._state = { confId: confId, cid: cid };
    updateButton();
  }

  // 结束 mock 会议 -----------------------------------------------------------
  function stop() {
    var st = state();
    var ump = findUmp();
    if (!st) {
      console.warn("[mockMeeting] 当前没有进行中的 mock 会议");
      return;
    }
    // 优先走真实释放事件链路（移除组件 + "会议已结束"提示）
    fire("PhoneConfNotify", "OnConfRelease", {
      eventName: "OnConfRelease",
      rsp: "3008", // 视频非本端挂机事件 → 移除会议弹窗
      value: { confId: st.confId, cid: st.cid },
    });
    // 兜底移除 + 清理计时器与状态（对齐 closeMetting 的本地清理逻辑）
    var dom = document.getElementById("ump-sdk-metting-out-dialog-" + st.confId) ||
      document.querySelector(".ump-sdk-metting-card");
    if (dom) dom.remove();
    if (ump) {
      ump.clearTimerHandler("videoTimer", st.cid);
      ump.metting.setGridPerson = [];
      ump.metting.setPageGridPerson = [];
      ump.metting.cid = null;
    }
    mockMeeting._state = null;
    updateButton();
    console.log("[mockMeeting] mock 会议已结束，confId =", st.confId);
  }

  // 悬浮按钮 -----------------------------------------------------------------
  function updateButton() {
    var btn = document.getElementById("mock-meeting-btn");
    if (!btn) return;
    btn.textContent = state() ? "结束Mock会议" : "发起Mock会议";
    btn.style.background = state() ? "#d93026" : "#1f6feb";
  }

  function mountButton() {
    if (document.getElementById("mock-meeting-btn")) return;
    var btn = document.createElement("div");
    btn.id = "mock-meeting-btn";
    btn.textContent = "发起Mock会议";
    btn.style.cssText =
      "position:fixed;left:12px;bottom:12px;z-index:99999;padding:8px 16px;" +
      "background:#1f6feb;color:#fff;border-radius:4px;cursor:pointer;font-size:13px;" +
      "box-shadow:0 2px 8px rgba(0,0,0,.35);user-select:none;";
    btn.onclick = function () {
      state() ? stop() : start();
    };
    document.body.appendChild(btn);
  }

  // 对外 API -----------------------------------------------------------------
  window.mockMeeting = {
    _state: null,
    start: start,
    stop: stop,
  };

  if (document.body) {
    mountButton();
  } else {
    document.addEventListener("DOMContentLoaded", mountButton);
  }
})();
