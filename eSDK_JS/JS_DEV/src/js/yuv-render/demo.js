/**
 * @description 创建播放器demo
 * @param config = {port: 端口，必传,box: 必传，挂在player的DOM }
 */
class CREATE_PLAYER_DEMO {
  constructor(config) {
    console.info("CREATE_PLAYER_DEMO.config", config);
    const { wsUrl, port, box, sharpType = { width: 400, height: 216 }, changeCB = () => {}, cid } = config;
    if (!port || !box || !wsUrl) CREATE_PLAYER_DEMO.error_tip("请传入正确配置!");

    this.yuvIndex = window.yuvIndex || 1;
    this.playerBox = box;
    if (!cid) return new Error("请传入cid");
    const playerConfig = { wsUrl, el: box, sharpType, cid };
    const player = new MSP_PLAYER(playerConfig);
    this.player = player;
    this.init_player_dom();
    this.changeCB = changeCB;
  }
  static error_tip(text = "出错了") {
    throw new Error(text);
  }
  init_player_dom() {
    const domStr = `
      <div style="position: absolute;bottom:0;display:flex;">
        <button id="ppp_btn_pause_${this.yuvIndex}">暂停</button>
        <button id="ppp_btn_play_${this.yuvIndex}">播放</button>
        <button id="ppp_btn_close_${this.yuvIndex}">关闭</button>
        <button id="ppp_btn_change_${this.yuvIndex}">改变分辨率</button>
      </div>
      `;
    this.playerBox.style.position = "relative";
    const dom = this.createDocument(domStr);
    this.playerBox.appendChild(dom);
    const pauseBtn = document.getElementById(`ppp_btn_pause_${this.yuvIndex}`);
    const playBtn = document.getElementById(`ppp_btn_play_${this.yuvIndex}`);
    const closeBtn = document.getElementById(`ppp_btn_close_${this.yuvIndex}`);
    const changeBtn = document.getElementById(`ppp_btn_change_${this.yuvIndex}`);
    console.log("www2", this.player);
    pauseBtn.onclick = () => {
      this.player.pause();
    };
    playBtn.onclick = () => {
      this.player.play();
    };
    closeBtn.onclick = () => {
      this.playerBox.innerHTML = "";
      this.playerBox.style.width = "0";
      this.playerBox.style.height = "0";
      const callback = (data) => {
        console.info("[关闭播放器]----ACTION----notifyMSP----data：", data);
      };
      this.player.stop(callback);
    };
    changeBtn.onclick = () => {
      this.changeCB();
      const rMaps = {
        1: { width: 2560, height: 1440 },
        2: { width: 1920, height: 1080 },
        3: { width: 1280, height: 720 },
        4: { width: 720, height: 480 },
        5: { width: 352, height: 288 },
      };
      const changeR = () => {
        let WINDOW_RESOLUTION_INDEX = window.WINDOW_RESOLUTION_INDEX;
        this.player.changeVideResolution(rMaps[WINDOW_RESOLUTION_INDEX]);
        console.info("this.player-change", this.player);
        const { width, height } = rMaps[WINDOW_RESOLUTION_INDEX];
        this.playerBox.style.width = width + "px";
        this.playerBox.style.height = height + "px";
      };
      if (!window.WINDOW_RESOLUTION_INDEX) {
        window.WINDOW_RESOLUTION_INDEX = 1;
        changeR();
      } else {
        if (window.WINDOW_RESOLUTION_INDEX === 5) {
          window.WINDOW_RESOLUTION_INDEX = 1;
          return changeR();
        }
        window.WINDOW_RESOLUTION_INDEX++;
        changeR();
      }
    };
  }
  createDocument(txt) {
    const id = `ppp_btn_box_${this.yuvIndex}`;
    const template = `<div class='child' id="${id}">${txt}</div>`;
    let tempNode = document.createElement("div");
    tempNode.innerHTML = template;
    return tempNode.firstChild;
  }
  closeFunc(){
	  this.playerBox.innerHTML = "";
      this.playerBox.style.width = "0";
      this.playerBox.style.height = "0";
      const callback = (data) => {
        console.info("[关闭播放器]----ACTION----notifyMSP----data：", data);
      };
      this.player.stop(callback);
  }
}
