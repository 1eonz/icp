/**
 * A object manage dataset and i18n resources
 * 
 * dataset: a object, represent dataset
 * 
 * init() read i18n and dataset resources from files
 * set lang(value) change language and trigger ui fresh
 */
let recvVideoDialCid = '0';
let recvAudioDialCid = '0';
const configExtension = {
    dataset: {},
    backupDataset: {},
    _datasetUrl: './assets/dataset.json',
    _i18nUrl: './assets/strings_zh.properties',
    _lang: 'cn',
    _i18n: { "cn": null },
    _datasetReadyEvent: null,
    _triggerRefreshEvent: null,
    _i18nGetter: function () { return this._i18n.cn },
    init: function () {
        var isIE = /*@cc_on!@*/ false || !!document.documentMode;
        if (isIE) {
            this._datasetReadyEvent = document.createEvent("Event");
            this._datasetReadyEvent.initEvent('dataset-ready', true, true);
            this._triggerRefreshEvent = document.createEvent("Event");
            this._triggerRefreshEvent.initEvent('trigger-refresh-event', true, true);
        } else {
            this._datasetReadyEvent = new CustomEvent("dataset-ready", { detail: "none" });
            this._triggerRefreshEvent = new CustomEvent("trigger-refresh-event", { detail: "none" });
        }

        document.addEventListener("dataset-ready", () => {
            this._readI18n();
        });

        this._readDataSet();
    },
    _readDataSet: function () {
        this.dataset = {
            models: {
                "auth": auth,
                "voice": voice,
                "video": video,
                "group": group,
                "conf": conf,
                "sms": sms,
                "gis": gis,
                "query": query,
                "device": device,
                "broadcastinfo": broadcastinfo
            }
        };
        this.backupDataset = JSON.parse(JSON.stringify(this.dataset));
        this._readI18n();
        document.dispatchEvent(this._datasetReadyEvent);
    },
    _readI18n: function () {
        if (this._i18n[this._lang] != null) {
            document.dispatchEvent(this._triggerRefreshEvent);
            return;
        } else {
            this._i18n[this._lang] = {};
        }

        const data = this._lang === 'cn' ? i18nCn : i18nEn;

        const newDataset = {};

        for (let key in data) {
            let arr = key.split('.');
            let ite = newDataset;

            arr.forEach((v, i) => {
                if (!ite[v]) ite[v] = {};
                if (i === arr.length - 1) {
                    ite[v] = decodeURI(data[key]);
                } else {
                    ite = ite[v];
                }
            });
        }

        this.i18n = newDataset;
        document.dispatchEvent(this._triggerRefreshEvent);
    }
};

if (typeof Config !== 'undefined') {
    Object.defineProperties(Config, {
        lang: {
            get() {
                return this._lang;
            },
            set(value) {
                if (value === 'cn') {
                    this._lang = 'cn';
                    this._i18nUrl = './assets/strings_zh.properties';
                    this._i18nGetter = () => this._i18n.cn;
                } else {
                    this._lang = 'en';
                    this._i18nUrl = './assets/strings_en.properties';
                    this._i18nGetter = () => this._i18n.en;
                }
                this._readI18n();
            }
        },
        i18n: {
            get() {
                return this._i18nGetter();
            },
            set(value) {
                if (this._lang === 'cn') {
                    this._i18n.cn = value;
                } else {
                    this._i18n.en = value;
                }
            }
        }
    });

    Object.assign(Config, configExtension);
}


/**
 * A object manage ui
 * 
 * currentGroup: string, current model
 * currentInterface: string, current interface
 * 
 * init() initialized eidtors and add eventlisteners
 * refreshPage(value) refresh the whole page according to current dataset and i18n resources.
 */
var uiManager = {
    isSilence: false,

    currentGroup: 'auth',

    currentInterface: 'unifiedLogin',

    _colorChanged: null,

    /**
     * init() function
     */
    init: function() {
        this._initEventListener();
    },

    /**
     * refreshPage() refresh the whole page according to current dataset and i18n resources.
     */
    refreshPage: function() {
        if (!$.isEmptyObject(Config.dataset)) {
            $("#interface-name").text(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].header);
            
            const heads = Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].header;
            const tempCurrentInterface = this.currentInterface;
            const tempCurrentGroup = this.currentGroup;
            if (heads.includes('video.release')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = '0';
                Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
                    if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"] && 
                    cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["isVideoDial"] == '0') {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
                    }
                });
                if ('0' == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid){
                    Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
                        if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]) {
                            Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
                        }
                    });
                }
            }
            if (heads.includes('conf.endConf')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = "";
                Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
                    if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"] && 
					undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["confId"] ) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["confId"];
                    }
                });
            }
            if (heads.includes('conf.exitAudioConf') || heads.includes('conf.exitVideoConf')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = '0';
                Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
                    if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"] && 
					undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["confId"] ) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
                    }
                });
            }
            if (heads.includes('video.answer') || heads.includes('video.reject') ) {
                if ('0'!=recvVideoDialCid) {
                    Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = recvVideoDialCid;
                }
            }
            if (heads.includes('video.monitorVideo') || heads.includes('video.dialVideo') || heads.includes('video.answer')
            || heads.includes('conf.createConf') || heads.includes('conf.joinConf') || heads.includes('conf.acceptVideoConf')) { 
				Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID = 'playerDiv1';
                var containerIDs = ['playerDiv1', 'playerDiv2', 'playerDiv3', 'playerDiv4', 'playerDiv5', 'playerDiv6', 'playerDiv7', 'playerDiv8', 'playerDiv9',
                'playerDiv10', 'playerDiv11', 'playerDiv12', 'playerDiv13', 'playerDiv14', 'playerDiv15', 'playerDiv16', 'playerDiv17', 'playerDiv18', 'playerDiv19',
                'playerDiv20', 'playerDiv21', 'playerDiv22', 'playerDiv23', 'playerDiv24', 'playerDiv25', 'playerDiv26', 'playerDiv27', 'playerDiv28', 'playerDiv29',
                'playerDiv30'];
                var isPlayerContaineridRepeat = false;
                for (const key of Object.keys(cloudICP.util.callStatusMgr.windowInfos)) {
                    if(cloudICP.util.callStatusMgr.windowInfos[key].playerContainerID == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID){
                        isPlayerContaineridRepeat = true;
                        break;
                    }
                };
                if(true == isPlayerContaineridRepeat) {
                    for (const keyContainerID of Object.keys(containerIDs)) {
                        isPlayerContaineridRepeat = false;
                        for (const key of Object.keys(cloudICP.util.callStatusMgr.windowInfos)) {
                            if(cloudICP.util.callStatusMgr.windowInfos[key].playerContainerID == containerIDs[keyContainerID]){
                                isPlayerContaineridRepeat = true;
                                break;
                            }
                        }
                        if(false == isPlayerContaineridRepeat) {
                            Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID = containerIDs[keyContainerID];
                            break;
                        }
                    }
                }
            }
        
            let str = JSON.stringify(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params, null, 4);

            let findex = str.indexOf("function(data) {printLog(data);}");
            let eindex = findex + "function(data) {printLog(data);}".length;

            let newStr = str.substr(0, findex - 1) + str.substr(findex, "function(data) {printLog(data);}".length) + str.substr(eindex + 1);
            // this.inputEditor.setValue(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params);
            if (uiManager.currentInterface == 'unifiedLogin') {
                $('#input-editor').val("{\n    \"callback\": function(data) {printLog(data);}\n}");
                $('.common-label-input').attr('style', 'display: none');
                $('.common-label-loginonly').attr('style', 'display: unset');
            } else if (uiManager.currentInterface == 'unifiPasswordChange') {
                $('#input-editor').val("{\n    \"user\": \"10086\" \n    \"oldPassword\": \"*****\" \n    \"newPassword\": \"*****\" \n    \"callback\": function(data) {printLog(data);}\n}");
                $('.common-label-input').attr('style', 'display: none');
                $('.common-label-loginonly').attr('style', 'display: unset');
            } else{
                $('#input-editor').val(newStr);
                $('.common-label-input').attr('style', 'display: unset');
                $('.common-label-loginonly').attr('style', 'display: none');
            }


            if (Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface]["response"]) {
                this.insertResponseEditor(Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface]["response"])
            } else {
                this.insertResponseEditor('')
            }

            if (this.isSilence) {
                $('#silenc-mode-btn').text(Config.i18n.common.label.silencemode)
                $('.dark-primary-color').css({ "background-color": "black" });
                $('.accent-color').css({ "background-color": "black" });
                $('.light-primary-color').attr("style", "background-color: gray !important");
                $('#reset-log').mouseover(function() {
                    $(this).attr("style", "background-color: gray !important");
                }).mouseout(function() {
                    $(this).removeAttr("style");
                });
            } else {
                $('#silenc-mode-btn').text(Config.i18n.common.label.toomanymessages)
                $('.dark-primary-color').css({ "background-color": "#0097A7" });
                $('.accent-color').css({ "background-color": "#009688" });
                $('.light-primary-color').attr("style", "background-color: #B2EBF2 !important");
                $('#reset-log').mouseover(function() {
                    $(this).attr("style", "background-color: #00BCD4 !important");
                }).mouseout(function() {
                    $(this).removeAttr("style");
                });
            }
        }

        this._iterate(Config.i18n, '');
    },

    /**
     * insertResponseEditor(msg) insert string into response editor
     */
    insertResponseEditor: function(msg) {
        Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface].response = msg;
        $('#response-editor').val(JSON.stringify(msg, null, 4));
    },

    editorOnChange: function() {
        let index = $('#input-editor').val().indexOf('function(data) {printLog(data);}')
        let str = $('#input-editor').val().substr(0, index) + " null}";
        try {
            var param = JSON.parse(str);
        } catch (err) {
            window.alert(err);
            Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params = 
                $.extend(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].paramsfig,
                    Config.backupDataset.models[this.currentGroup].interfaces[this.currentInterface].params
                )
            this.refreshPage();
            return;
        }
        param["callback"] = "function(data) {printLog(data);}"
        Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params = param;
    },

    /**
     * langChange() click function, change language
     */
    langChange: function(value) {
        if (value == 1) {
            Config.lang = 'cn';
        } else {
            Config.lang = 'en';
        }
    },

    /**
     * groupTitleClick() click function
     */
    groupTitleClick: function(index) {
        if ($('#sublist-' + index).css('display') == 'none') {
            $('#sublist-' + index).css('display', 'block');
        } else {
            $('#sublist-' + index).css('display', 'none');
        }
    },

    /**
     * isSilenceClick() click function
     */
    isSilenceClick: function() {
        this.isSilence = !this.isSilence;
        var func;

        if (this.isSilence == true) {
            func = function() {};
        } else {
            func = function(data) {
                if (typeof data["eventName"] != 'undefined' && data["eventName"] == "OnDispatchKickOutNotifyEvent") {
                    $("#logined-user").text(Config.i18n.common.label.usernotlogined);
                    window.alert(Config.i18n.common.label.kickout);
                }
                printLog(data, true);
            }
        }

        cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnVDMStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType": "GroupNotify", "eventName": "OnTalkingGroupStatusChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType": "GroupNotify", "eventName": "OnTalkingGroupFixedMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupTerminalMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupStateChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupOptFailed", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupStateChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChangeFailure", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnDisConnection", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnConnection", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnGroupCallStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnRecvStateMsgNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnVideoStreamSPSEvent", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnUpdateMsp", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMspInstallRunStatus", "callback": func});

        this.refreshPage();
    },

    /**
     * groupTitleClick() click function
     */
    resetLog: function() {
        $('#log-area').val('');
    },

    /**
     * inputReset() click function, reset values of input editor
     */
    inputReset: function() {
        Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params = {};

        Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params =
        $.extend(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params,
            Config.backupDataset.models[this.currentGroup].interfaces[this.currentInterface].params
        );

        if (Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface]["response"]) {
            Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface]["response"] = '\"\"';
        }
        this.refreshPage();
    },

    loginClick: function() {
        Config.dataset.models["auth"].interfaces["unifiedLogin"].params = {
            user: $('#input-isdn').val(),
            password: $('#input-password').val(),
            force: $('#input-force').is(':checked').toString()
        }
        invokeCloudICPSDK("auth", "unifiedLogin");
        return;
    },

    changePWDClick: function() {
        if ($('#re-enter-password').val() != $('#new-password').val()) {
            alert("Re-Enter password should equal with new password.")
            return;
        }
        Config.dataset.models["auth"].interfaces["unifiPasswordChange"].params = {
            user: $('#input-user').val(),
            oldPassword: $('#old-password').val(),
            newPassword: $('#new-password').val()
        }
        invokeCloudICPSDK("auth", "unifiPasswordChange");
    },

    changeMdcAddress: function () {
        var mdcIP = $('#input-mdcIp').val();
        if (!(/^(([1-9]?\d|1\d{2}|2[0-4]\d|25[0-5])\.){3}([1-9]?\d|1\d{2}|2[0-4]\d|25[0-5])$/.test(mdcIP))) {
            alert("mdc的ip地址无效.")
            return;
        }
        var ansswer = confirm("确定需要改变mdc的ip地址？");
        if (ansswer && (undefined != cloudICP) && (undefined != cloudICP.dispatch)) {
            
            if(undefined == cloudICP.config["hasExeCheckMsp"]) {
                cloudICP.dispatch.device.checkMSPIsInstall({
                    mdcip: mdcIP,
                    callback: function(data){
                        printLog(data, true);
                    }
                });
            }
            cloudICP.dispatch.webSocket.ModifyMdcIp({ mdcip: mdcIP,callback: cloudICP.dispatch.webSocket.getModifyMdcip });
        }
        return;
    },

    /**
     * _initEventListener() add event listener
     */
    _initEventListener: function() {
        document.addEventListener("dataset-ready", function(e) {
            var template = $.templates("#menuTemplate");
            var html = template.render(Config.dataset.models);
            $('#doc-list-placeholder').html(html);
            $('#sdk-server-ip-btn').text('SDK Server IP: ' + Config.serverAddress);

            $('.fakelink').each(function(index, value) {
                $(this).click(function(event) {
                    event.preventDefault();


                    uiManager.currentInterface = $(this).attr('mytag');
                    uiManager.currentGroup = $(this).parent().parent().attr('mytag');

                    if (uiManager.currentInterface == 'unifiedLogin') {
                        $("#login-input-block").removeAttr("style");
                        $("#change-password-block").attr("style", "display: none");
                        $("#change-mdcip-block").attr("style", "display: none");
                        $('#reset-click').attr("style", "display: none");
                        $('#send-click').attr("style", "display: none");
                        $("#input-editor").prop("disabled", true);
                    } else if(uiManager.currentInterface == 'unifiPasswordChange') {
                        $("#change-password-block").removeAttr("style");
                        $("#change-mdcip-block").removeAttr("style");
                        $("#login-input-block").attr("style", "display: none");
                        $('#reset-click').attr("style", "display: none");
                        $('#send-click').attr("style", "display: none");
                        $("#input-editor").prop("disabled", true);
                        $("#video-container").attr("style", "display: none");
                        if ((undefined != cloudICP) && (undefined != cloudICP.dispatch) && (undefined != cloudICP.dispatch.webSocket) && (undefined != cloudICP.dispatch.webSocket.getLocalIp) && (undefined != cloudICP.dispatch.webSocket.getLocalIpCallBack)) {
                            $('#input-mdcIp').val(cloudICP.config["mdcip"]);
                            $('#msp-version').html("[mspVersion:" + cloudICP.config["mspVersion"] + "]");
                            cloudICP.dispatch.webSocket.getLocalIp({ callback: cloudICP.dispatch.webSocket.getLocalIpCallBack });
                        }
                    } else {
                        $("#login-input-block").attr("style", "display: none");
                        $("#change-password-block").attr("style", "display: none");
                        $("#change-mdcip-block").attr("style", "display: none");
                        $('#reset-click').attr("style", "display: unset");
                        $('#send-click').attr("style", "display: unset");
                        $("#input-editor").prop("disabled", false);
                    }

                    $('#body-model-name').removeClass();
                    $('#body-model-name').addClass(uiManager.currentGroup + '-modelname');

                    $('#body-interface-name').removeClass();
                    $('#body-interface-name').addClass(uiManager.currentGroup + '-interfaces-' + uiManager.currentInterface);

                    $('#send-click').attr('onclick', 'invokeCloudICPSDK(uiManager.currentGroup,uiManager.currentInterface)');

                    if (uiManager._colorChanged != null) {
                        uiManager._colorChanged.removeClass('light-primary-color')
                        uiManager._colorChanged.removeAttr("style");
                    }

                    $(this).addClass('light-primary-color');
                    if (uiManager.isSilence) {
                        $('.light-primary-color').attr("style", "background-color: gray !important");
                    }

                    uiManager._colorChanged = $(this);

                    document.dispatchEvent(Config._triggerRefreshEvent);
                    return false;
                });

                if (index == 0) {
                    $(this).parent().parent().prev().click();
                    $(this).click();
                }
            });
        });

        document.addEventListener("trigger-refresh-event", function(e) {
            uiManager.refreshPage();
        });
    },

    /**
     * _iterate() recursivly process object
     */
    _iterate: function(obj, parent) {
        if (parent != '') {
            parent = parent + '-';
        }

        for (var property in obj) {
            if (obj.hasOwnProperty(property)) {
                if (typeof obj[property] == "object") {
                    this._iterate(obj[property], parent + property);
                } else {
                    if (property != '') {
                        $('.' + parent + property).text(obj[property])
                    }
                }
            }
        }
    }
}

/**
 * invokeCloudICPSDK(modelname, interface) invoke cloud icp sdk
 * @param {String} modelname
 * @param {String} interface
 */
function invokeCloudICPSDK(modelname, interface) {
    let params = Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface].params;
    let heads = Config.dataset.models[uiManager.currentGroup].interfaces[uiManager.currentInterface].header;
    if (heads.split(".") instanceof Array) {
        modelname = heads.split(".")[2];
    }
    
    const tempCurrentInterface = uiManager.currentInterface;
    const tempCurrentGroup = uiManager.currentGroup;
	if (heads.includes('video.release') && '0' == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid) {
		Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = '0';
		Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
			if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"] && 
			cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]["isVideoDial"] == '0') {
				Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
			}
		});
		if ('0' == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid){
			Object.keys(cloudICP.util.callStatusMgr.videoMediaInfoBuf).forEach(function (key) {
				if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[key]["value"]) {
					Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
				}
			});
		}
	}
    if (heads.includes('video.monitorVideo') || heads.includes('video.dialVideo') || heads.includes('video.answer')
    || heads.includes('conf.createConf') || heads.includes('conf.joinConf') || heads.includes('conf.acceptVideoConf')) {   
        var containerIDs = ['playerDiv1', 'playerDiv2', 'playerDiv3', 'playerDiv4', 'playerDiv5', 'playerDiv6', 'playerDiv7', 'playerDiv8', 'playerDiv9',
        'playerDiv10', 'playerDiv11', 'playerDiv12', 'playerDiv13', 'playerDiv14', 'playerDiv15', 'playerDiv16', 'playerDiv17', 'playerDiv18', 'playerDiv19',
        'playerDiv20', 'playerDiv21', 'playerDiv22', 'playerDiv23', 'playerDiv24', 'playerDiv25', 'playerDiv26', 'playerDiv27', 'playerDiv28', 'playerDiv29',
        'playerDiv30'];                 
        var isPlayerContaineridRepeat = false;
        for (const key of Object.keys(cloudICP.util.callStatusMgr.windowInfos)) {
            if(cloudICP.util.callStatusMgr.windowInfos[key].playerContainerID == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID){
                isPlayerContaineridRepeat = true;
                break;
            }
        };
        if(true == isPlayerContaineridRepeat) {
            for (const keyContainerID of Object.keys(containerIDs)) {
                isPlayerContaineridRepeat = false;
                for (const key of Object.keys(cloudICP.util.callStatusMgr.windowInfos)) {
                    if(cloudICP.util.callStatusMgr.windowInfos[key].playerContainerID == containerIDs[keyContainerID]){
                        isPlayerContaineridRepeat = true;
                        break;
                    }
                }
                if(false == isPlayerContaineridRepeat) {
                    Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID = containerIDs[keyContainerID];
                    break;
                }
            }
        }
    }

    var passInPrams = {}
    passInPrams = $.extend(passInPrams, params);
    if (interface == 'loginToMDC') {
        passInPrams['callback'] = function(data) {
            if (data["rsp"] == 0) {
                $("#logined-user").text(Config.i18n.common.label.user + Config.dataset.models.auth.interfaces.loginToMDC.params.isdn);
            }
            printLog(data);
        };
    } else if (interface == 'unifiedLogin') {
        passInPrams['callback'] = function(data) {
            if (data["rsp"] == 0) {
                $("#logined-user").text(Config.i18n.common.label.user + Config.dataset.models.auth.interfaces.unifiedLogin.params.user);
            }
            printLog(data);
        };
    } else if (interface == 'unifiedLogout') {
        passInPrams['callback'] = function(data) {
            if (data["rsp"] == 0) {
                $("#logined-user").text(Config.i18n.common.label.usernotlogined);
            }
            printLog(data);
        };
    } else if (interface == 'unifiPasswordChange') {
        passInPrams['callback'] = function (data) {
            if (data["rsp"] == 0) {
                $("#logined-user").text(Config.i18n.common.label.usernotlogined);
            }
            printLog(data);
        };
    } else if (interface == 'configSdkserverDNS') {
        passInPrams['callback'] = function (data) {
            printLog(data);
        };
    } else if (interface == 'logoutFromMDC') {
        passInPrams['callback'] = function(data) {
            if (data["rsp"] == 0) {
                $("#logined-user").text(Config.i18n.common.label.usernotlogined);
            }
            printLog(data);
        };
    } else {
        passInPrams['callback'] = function(data) {
            if (uiManager.isSilence) {
                if (modelname == "query") {
                    var modiData = {};
                    modiData["rsp"] = data["rsp"];
                    modiData["desc"] = data["desc"];
                    printLog(modiData);
                    return;
                }
            }
            printLog(data);
        };
    }

    // check if the custom function call is defined
    if (undefined == this[modelname] || undefined == this[modelname][interface]) {
        cloudICP['dispatch'][modelname][interface](passInPrams);
    } else {
        this[modelname][interface](passInPrams);
    }
}

function format(fmt) {
    var o = {
        "M+": this.getMonth() + 1, //月份 
        "d+": this.getDate(), //日 
        "h+": this.getHours(), //小时 
        "m+": this.getMinutes(), //分 
        "s+": this.getSeconds(), //秒 
        "q+": Math.floor((this.getMonth() + 3) / 3), //季度 
        "S": this.getMilliseconds() //毫秒 
    };
    if (/(y+)/.test(fmt)) {
        fmt = fmt.replace(RegExp.$1, (this.getFullYear() + "").substr(4 - RegExp.$1.length));
    }

    for (var k in o) {
        if (new RegExp("(" + k + ")").test(fmt)) {
            fmt = fmt.replace(RegExp.$1, (RegExp.$1.length == 1) ? (o[k]) : (("00" + o[k]).substr(("" + o[k]).length)));
        }
    }
    return fmt;
};

function printLog(msg, isEvent) {
    if (uiManager.isSilence) {
        if (msg["eventName"] == "OnRecvGISNotify" ||
            msg["eventName"] == "OnUserStatusNotify") {
            return;
        }
    };

    var logMsg = 'Event';
    if (isEvent == null) {
        uiManager.insertResponseEditor(msg);
        return;
    }
    var rspValue = 0;
    if(msg.rsp){
        rspValue = parseInt(msg.rsp);
    }
    switch(rspValue){
        case 3002:
            recvVideoDialCid = msg.value.cid;
        break;
        case 3009:
            recvVideoDialCid = '0';
        break;
        default:
        break;
    }
    var date = cloudICP.util.getCurrentDate();//new Date().format("yyyy-MM-dd hh:mm:ss");
    $('#log-area').val($('#log-area').val() + '[' + date + '] ' + logMsg + ': ' + JSON.stringify(msg) + '\n');
    $('#log-area').scrollTop($('#log-area')[0].scrollHeight);
}

ICPSDK_Dispatch_Event.prototype.printEvent = function(data) {
    if (typeof data == 'undefined') {
		return;
	}
    if (data["eventName"] == "onMediaNotify") {
        return;
    }
    if (data["eventName"] == "OnDisConnection" && data["moduleType"] == "3") {
        // 弹窗提示网络异常，并提供一个按钮重新加载刷新页面
        let $dialog = $(`
            <div id="network-error-dialog" style="position:fixed;top:0;left:0;width:100vw;height:100vh;z-index:9999;background:rgba(0,0,0,0.4);display:flex;align-items:center;justify-content:center;">
                <div style="background:#fff;padding:32px 40px;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,0.2);text-align:center;min-width:300px;">
                    <div style="font-size:20px;color:#d32f2f;margin-bottom:18px;">网络异常</div>
                    <div style="font-size:15px;color:#333;margin-bottom:24px;">检测到网络异常，请检查您的网络连接。</div>
                    <button id="reload-page-btn" style="padding:8px 24px;font-size:16px;background:#1976d2;color:#fff;border:none;border-radius:4px;cursor:pointer;">重新加载页面</button>
                </div>
            </div>
        `);
        $("body").append($dialog);
        $("#reload-page-btn").on("click", function() {
            location.reload();
        });
    }
    
    if (data["eventName"] == "OnDispatchKickOutNotifyEvent") {
        $("#logined-user").text(Config.i18n.common.label.usernotlogined);
        window.alert(Config.i18n.common.label.kickout);
    }
	if (typeof data["eventName"] != 'undefined' && data["eventName"] == "OnUpdateMsp") {
		var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
		if (checkMspBtnObj) {
            $("#check-msp-btn-msg").text("MSP版本与jssdk版本不同");				
            var messageElement = document.getElementById('open-msp-result-message');
            if (messageElement) {
                // 1:（ARM），0:（x86/x64）
                var iSystemType = getDecodeTypeByArch();
                var strUrl;
                if (iSystemType == 1) {
                    strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
                    + "/msp_" + cloudICP.config.mspVersion + "_arm64.deb";
                } else {
                    strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
                    + "/msp_" + cloudICP.config.mspVersion + "_x64.zip";
                }
                var strVersion = "MSP_V" + cloudICP.config.mspVersion + ".zip";
                messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
                + '<b style="text-align:left;font-size:18px"> MSP 插件已运行安装版本：</b>' 
                + '<b style="color:blue;font-size:14px">MSP_V' + data["mspVersion"] + '.zip</b>'
                + '<b style="text-align:left;font-size:18px">，目标版本下载链接: </b>' 
                + '<a style="color:red;font-size:16px" href="' + strUrl + '">' + strVersion + '</a>';
            }
		}
	}
	if (typeof data["eventName"] != 'undefined' && data["eventName"] == "OnMspInstallRunStatus") {
		var checkMspBtnObj = document.getElementById("check-msp-btn-msg");
        var messageElement = document.getElementById('open-msp-result-message');
		if (checkMspBtnObj && messageElement && undefined != data["status"]) {
            // 1:（ARM），0:（x86/x64）
            var iSystemType = getDecodeTypeByArch();
            var strUrl;
            if (iSystemType == 1) {
                strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
                + "/msp_" + cloudICP.config.mspVersion + "_arm64.deb";
            } else {
                strUrl = "https://" + cloudICP.config.serverDomain + ":8010/" + cloudICP.config.mspVersion 
                + "/msp_" + cloudICP.config.mspVersion + "_x64.zip";
            }
            var strVersion = "MSP_V" + cloudICP.config.mspVersion + ".zip";
            switch (data.status) {
                case 1:
                    $("#check-msp-btn-msg").text("MSP插件未安装");
                    messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
					+ '<b style="text-align:left;font-size:18px"> MSP 插件未安装。请下载、安装MSP插件: </b>' + '<a style="color:red;font-size:16px" href="' 
					+ strUrl + '">' + strVersion + '</a>';
                    break;
                case 2:
                    $("#check-msp-btn-msg").text("MSP插件已安装");
                    messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
                    + '<font>MSP 插件已安装。</font>';
                    break;
                case 3:
                    $("#check-msp-btn-msg").text("MSP插件未启动");
                    messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
                    + '<font>MSP 插件未启动。</font>';
                    break;
                case 4:
                    $("#check-msp-btn-msg").text("MSP插件已启动");
                    messageElement.innerHTML = '<b id="checkmsp-message" style="text-align:left;color:#0000FF;font-size:18px">检测结果：</b>' 
                    + '<font>MSP 插件已启动。</font>';
                    break;
                default:
                    $("#check-msp-btn-msg").text("MSP插件状态异常");	
            }    
		}
	}
    printLog(data, true);
}


//initialize CloudICP js sdk
let config = {
	...Config,
    mediaType: "2",
    isDemo: true,
}

config["sdkStatusNotify"] = function(data) {
    var date = cloudICP.util.getCurrentDate();//new Date().format("yyyy-MM-dd hh:mm:ss");
    if (typeof data["mdcip"] != 'undefined' && data["mdcip"] != undefined) {
        delete data["mdcip"];
    }
    $('#log-area').val($('#log-area').val() + '[' + date + '] SDK Status Nofity : ' + JSON.stringify(data) + '\n');
    $('#log-area').scrollTop($('#log-area')[0].scrollHeight);
}


uiManager.init();
Config.init();
var icp = new ICPSDK(config);




// var timer;
// function startTimer(){clearTimeout(timer);timer=setTimeout(function(){
//     if (cloudICP.userInfo["isdn"]) {
//         cloudICP.dispatch.auth.unifiedLogout({"callback": function(data) {
//             if (data["rsp"] == 0) {
//                 $("#logined-user").text(Config.i18n.common.label.usernotlogined);
//                 window.alert(Config.i18n.common.label.autologout);
//             }
//         } })
//     }
// },600 *1000);}
// document.onmousemove=document.onmousedown=startTimer

