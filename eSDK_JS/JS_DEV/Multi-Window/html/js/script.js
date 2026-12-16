/**
 * A object manage dataset and i18n resources
 * 
 * dataset: a object, represent dataset
 * 
 * init() read i18n and dataset resources from files
 * set lang(value) change language and trigger ui fresh
 */
 let audioFileInput = null;
 
 let recvVideoDialCid = '0';
 let recvAudioDialCid = '0';
 
 var callback = undefined;
 var isOpenEventHandle = true;
 Config = $.extend(Config, {

    dataset: {},

    backupDataset: {},

    // location of the dataset file
    _datasetUrl: './assets/dataset.json',

    // location of the i18n file
    _i18nUrl: './assets/strings_zh.properties',

    // language, 'cn' represent Chinese and 'en' represent English
    _lang: 'cn',

    // i18n key-value sets
    _i18n: { "cn": null },

    // a event tell dataset is loaded
    _datasetReadyEvent: null,

    // a event to trigger refreshing the whole page
    _triggerRefreshEvent: null,

    /**
     * init() function
     */
    init: function() {
        var isIE = /*@cc_on!@*/ false || !!document.documentMode;
        if (isIE) {
            this._datasetReadyEvent = document.createEvent("Event");
            this._datasetReadyEvent.initEvent('dataset-ready', true, true);
            this._triggerRefreshEvent = document.createEvent("Event");
            this._triggerRefreshEvent.initEvent('trigger-refresh-event', true, true);
        } else {
            this._datasetReadyEvent = new CustomEvent("dataset-ready", { "defail": "none" });
            this._triggerRefreshEvent = new CustomEvent("trigger-refresh-event", { "defail": "none" });
        }

        document.addEventListener("dataset-ready", function(e) {
            Config._readI18n();
        });

        this._readDataSet();
    },

    /**
     * lang() change language and trigger ui fresh
     * 
     * @param {String} value language,'cn' represent Chinese and 'en' represent English
     */
    set lang(value) {
        if (value == 'cn') {
            this._lang = 'cn';
            this._i18nUrl = './assets/strings_zh.properties';
            this._i18nGetter = function() { return this._i18n.cn };
        } else {
            this._lang = 'en';
            this._i18nUrl = './assets/strings_en.properties';
            this._i18nGetter = function() { return this._i18n.en };
        }

        this._readI18n();
    },

    /**
     * i18n() according to current language, assign i18n resources to relatived value
     * 
     * @param {Object} value i18n resourecs
     */
    set i18n(value) {
        if (this._lang == 'cn') {
            this._i18n.cn = value;
        } else {
            this._i18n.en = value;
        }
    },

    /**
     * i18n() according to current language, return relatived value 
     * 
     * @return {Object} i18n resourecs
     */
    get i18n() {
        return this._i18nGetter();
    },

    /**
     * _i18nGetter() according to current language, return relatived value 
     * 
     * @return {Object} i18n resourecs
     */
    _i18nGetter: function() { return this._i18n.cn },

    /**
     * _readDataSet() read dataset from the file by ajax. A dataset-ready event will be emited.
     */
    _readDataSet: function() {
        Config.dataset = {
            models: {
                "auth": auth,
                "ai": ai,
                "voice": voice,
                "video": video,
                "group": group,
                "conf": conf,
                "sms": sms,
                "gis": gis,
                "query": query,
                "device": device
            }
        };



        Config.backupDataset = JSON.parse(JSON.stringify(Config.dataset));
        Config._readI18n();
        document.dispatchEvent(Config._datasetReadyEvent);
    },

    /**
     * _readI18n() read i18n from the file by ajax. A trigger-refresh-event event will be emited.
     */
    _readI18n: function() {
        // if current language is loaded, emit the event.
        if (this._i18n[this._lang] != null) {
            document.dispatchEvent(Config._triggerRefreshEvent);
            return;
        } else {
            this._i18n[this._lang] = {};
        }

        if (this._lang == 'cn') {
            parse(i18nCn)
        } else {
            parse(i18nEn)
        }

        // ajax callback function        
        function parse(json) {
            let newDataset = {};

            for (value in json) {
                let arr = value.split('.');

                let ite = newDataset;

                function forFunc(v, i, a) {
                    if (ite[v] == null) {
                        ite[v] = {}
                    }

                    if (i == arr.length - 1) {
                        if (!$.isEmptyObject(ite[v])) {}
                        ite[v] = decodeURI(json[value]);
                        ite = newDataset;
                    } else {
                        ite = ite[v]
                    }
                }

                arr.forEach(forFunc)
            }

            Config.i18n = newDataset;
            document.dispatchEvent(Config._triggerRefreshEvent);
        }
    },
});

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
            if (heads.includes('video.answer') || heads.includes('video.reject') ) {
                if ('0' != recvVideoDialCid) {
                    Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = recvVideoDialCid;
                }
            }
            if (heads.includes('video.release')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = '0';
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && 'audioAndVideo' == value.type) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key;
                    }
                });
            }
            if (heads.includes('conf.endConf') || heads.includes('conf.joinConf') || heads.includes('conf.addConfMembers') || heads.includes('conf.hangupConfMember')
			    || heads.includes('conf.callConfMember') || heads.includes('conf.closeConfMemberCamera') || heads.includes('conf.muteConfMember') || heads.includes('conf.muteConf') || heads.includes('conf.watchConfMember')
			    || heads.includes('conf.watchMixPicture') || heads.includes('conf.broadcastConfMember') || heads.includes('conf.broadcastMixPicture') || heads.includes('conf.cancelBroadcastConfMember')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = "";
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && value.confId) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = value.confId;
                    }
                });
            }
            if (heads.includes('conf.cancelBroadcastMixPicture') || heads.includes('conf.startConfUploadWall') || heads.includes('conf.queryConferenceInfo') || heads.includes('conf.queryRecordURLByConfID')
			    || heads.includes('conf.setSpokenMember') || heads.includes('conf.delConfMember') || heads.includes('conf.proxyFloorGroup') || heads.includes('conf.proxyFloorGateway')
			    || heads.includes('conf.queryContinuousPresenceInfo') || heads.includes('conf.acceptApplyFloor') || heads.includes('conf.rejectApplyFloor') || heads.includes('conf.applyFloor')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = "";
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && value.confId) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = value.confId;
                    }
                });
            }
            if ('cloudICP.dispatch.conf.setChairman(param)'== heads || heads.includes('conf.prolongConfTime') || heads.includes('conf.lockVideoSource') || heads.includes('conf.lockConf')
			    || heads.includes('conf.delConf') || heads.includes('conf.queryCasConfInfos') || heads.includes('conf.queryConfURL') || heads.includes('conf.setTextTips')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = "";
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && value.confId) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.confId = value.confId;
                    }
                });
            }
            if (heads.includes('conf.exitAudioConf') || heads.includes('conf.exitVideoConf') || heads.includes('conf.holdConf') || heads.includes('conf.unholdConf')) {
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = '0';
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && value.confId && value.cid) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = value.cid;
                    }
                });
            }
            if (heads.includes('voice.answer') || heads.includes('voice.reject') ) {
                if ('0' != recvAudioDialCid) {
                    Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = recvAudioDialCid;
                }
            }
            // subscribeEvent/deSubscribeEvent 自动填充当前窗口的tabPageId（由SharedWorker握手后分配）
            if (tempCurrentInterface == 'subscribeEvent' || tempCurrentInterface == 'deSubscribeEvent') {
                if (typeof tabPageId != 'undefined' && tabPageId) {
                    Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.dstTabPageId = tabPageId;
                }
            }
            if (heads.includes('voice.release') ) {
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && undefined == value.isVideoDial && undefined != value.player) {
                        Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.cid = key
                    }
                });
            }
            if (heads.includes('video.monitorVideo') || heads.includes('video.dialVideo') || heads.includes('video.answer')
            || heads.includes('conf.createConf') || heads.includes('conf.joinConf') || heads.includes('conf.acceptVideoConf')) { 
                Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID = 'playerDiv1';
                var containerIDs = ['playerDiv1', 'playerDiv2', 'playerDiv3', 'playerDiv4', 'playerDiv5', 'playerDiv6', 'playerDiv7', 'playerDiv8', 'playerDiv9',
                'playerDiv10', 'playerDiv11', 'playerDiv12', 'playerDiv13', 'playerDiv14', 'playerDiv15', 'playerDiv16', 'playerDiv17', 'playerDiv18', 'playerDiv19',
                'playerDiv20', 'playerDiv21', 'playerDiv22', 'playerDiv23', 'playerDiv24', 'playerDiv25', 'playerDiv26', 'playerDiv27', 'playerDiv28', 'playerDiv29',
                'playerDiv30'];
                var isPlayerContaineridRepeat = false;
                _mediaWssMap.forEach((value, key) => {
                    if(undefined != value && value.playerContainerID == Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID) {
                        isPlayerContaineridRepeat = true;
                    }
                });
                if(true == isPlayerContaineridRepeat) {
                    for (const keyContainerID of Object.keys(containerIDs)) {
                        isPlayerContaineridRepeat = false;
                        _mediaWssMap.forEach((value, key) => {
                            if(undefined != value && value.playerContainerID == containerIDs[keyContainerID]) {
                                isPlayerContaineridRepeat = true;
                            }
                        });
                        if(false == isPlayerContaineridRepeat) {
                            Config.dataset.models[tempCurrentGroup].interfaces[tempCurrentInterface].params.playerContainerID = containerIDs[keyContainerID];
                            break;
                        }
                    }
                }
            }

            let str = JSON.stringify(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params, null, 4);

            let findex = str.indexOf("function() {printLog(data);}");
            let eindex = findex + "function() {printLog(data);}".length;

            let newStr = str.substr(0, findex - 1) + str.substr(findex, "function() {printLog(data);}".length) + str.substr(eindex + 1);
            // this.inputEditor.setValue(Config.dataset.models[this.currentGroup].interfaces[this.currentInterface].params);
            if (uiManager.currentInterface == 'unifiedLogin') {
                $('#input-editor').val("{\n    \"callback\": function() {printLog(data);}\n}");
                $('.common-label-input').attr('style', 'display: none');
                $('.common-label-loginonly').attr('style', 'display: unset');
            } else if (uiManager.currentInterface == 'unifiPasswordChange') {
                $('#input-editor').val("{\n    \"user\": \"10086\" \n    \"oldPassword\": \"*****\" \n    \"newPassword\": \"*****\" \n    \"callback\": function() {printLog(data);}\n}");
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
        let index = $('#input-editor').val().indexOf('function() {printLog(data);}')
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
        param["callback"] = "function() {printLog(data);}"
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
        // 同步 SDK 提示音语言（免插件模式提示音按 config.language 选择 cn/en 语音包，API 入参为 english/chinese）
        if (cloudICP && cloudICP.dispatch && cloudICP.dispatch.device) {
            cloudICP.dispatch.device.ChangeLanguage({
                language: ('en' == Config.lang) ? 'english' : 'chinese',
                callback: function(data) {
                    printLog(data);
                }
            });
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
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnVDMStatusNotify", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupStatusChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupFixedMemberChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupTerminalMemberChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupStateChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupOptFailed", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnPatchGroupStateChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnPatchGroupMemberChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChangeFailure", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnDisConnection", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnGroupCallStatusNotify", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChange", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnRecvStateMsgNotify", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnUpdateMsp", "callback": func});
        sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMspInstallRunStatus", "callback": func});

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
        let param = {
            mdcip: mdcIP
        }
        if (ansswer) {
            if (ansswer && (undefined != cloudICP) && (undefined != cloudICP.dispatch)) {
                if(undefined == cloudICP.config["hasExeCheckMsp"]) {
                    cloudICP.dispatch.device.checkMSPIsInstall({
                        mdcip: mdcIP,
                        callback: function(data){
                            printLog(data, true);
                        }
                    });
                }
            }
            sendMsg2ShareWorker(MessageType.REQUEST, ReqEnum.WEBSOCKET.CHANGEMDCIP, param)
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
                            $('#input-mdcIp').val(config["mdcip"]);
                            $('#msp-version').html("[mspVersion:" + config["mspVersion"] + "]");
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
                    
                    if (uiManager.currentInterface == 'audio2text') {
                        // 1. 获取容器元素
                        const container = document.getElementById('normal-input-header');

                        // ==== 动态添加按钮 ====
                        // 创建一个新的 button 元素                        
                        let newBtn = document.getElementById('getAudioFile-click-button');
                        if (!newBtn) {
                            newBtn = document.createElement('button');
                            
                            // 设置按钮的属性和文本
                            newBtn.className = "btn clickable-div dark-primary-color text-color";
                            newBtn.id = "getAudioFile-click-button";
                            newBtn.innerHTML = `<mytag class="common-label-AudioFile"></mytag>`;
                            newBtn.querySelector('.common-label-AudioFile').innerText = Config.i18n.common.label.AudioFile;
                                
                            newBtn.addEventListener('click', function() {
                                let fileInput = document.getElementById('audio-file-input');
                                if (!fileInput) {
                                    fileInput = document.createElement('input');
                                    fileInput.type = 'file';
                                    fileInput.id = 'audio-file-input';
                                    fileInput.accept = 'audio/*';
                                    fileInput.style.display = 'none';
                                    document.body.appendChild(fileInput);
                                    
                                    fileInput.addEventListener('change', function(event) {
                                        const file = event.target.files[0];
                                        
                                        if (!file) {
                                            console.warn('未选择任何文件');
                                            return;
                                        }

                                        if (!file.type.startsWith('audio/')) {
                                            alert('请选择音频文件！当前选择的文件类型为：' + file.type);
                                            fileInput.value = '';
                                            return;
                                        }

                                        console.log('文件选择成功:', file.name);
                                        console.log('类型:', file.type);
                                        console.log('大小:', (file.size / 1024).toFixed(2), 'KB');

                                        audioFileInput = file;
                                    });
                                }
                                
                                fileInput.click();
                            });
                        }

                        // 将按钮添加到页面的容器中
                        container.appendChild(newBtn);
                    } else {
                        const fileInput = document.getElementById('audio-file-input');
                        if (fileInput) {
                            fileInput.remove(); // 执行删除
                        }
                        const btnToDelete = document.getElementById('getAudioFile-click-button');
                        if (btnToDelete) {
                            btnToDelete.remove(); // 执行删除
                        }
                    }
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

uiManager.init();
Config.init();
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
            printLog(data);
        };
    } else if (interface == 'unifiedLogout') {
        passInPrams['callback'] = function(data) {
            printLog(data);
        };
    } else if (interface == 'unifiPasswordChange') {
        passInPrams['callback'] = function (data) {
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
    } else if (uiManager.isSilence && modelname == "query") {
        passInPrams['callback'] = function(data) {
            var modiData = {};
            modiData["rsp"] = data["rsp"];
            modiData["desc"] = data["desc"];
            printLog(modiData);
            return;
        }
    } else {
        passInPrams['callback'] = function(data) {
            printLog(data);
        }
    }
    
    if (interface == 'audio2text') {
        // 根据是否有文件选择不同的请求方式
        if (audioFileInput) {
            // 场景1：有文件 → 使用 multipart/form-data
            passInPrams.file = audioFileInput;
        }

    }
    // subscribeEvent/deSubscribeEvent：未指定目标窗口时，默认订阅给当前窗口
    if (interface == 'subscribeEvent' || interface == 'deSubscribeEvent') {
        if (!passInPrams['dstTabPageId'] && typeof tabPageId != 'undefined' && tabPageId) {
            passInPrams['dstTabPageId'] = tabPageId;
        }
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

function registerEvent() {
    var func;

    if (this.isSilence == true) {
        console.log("isSilence is true")
        func = function() {};
    } else {
        func = function(data) {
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
                        var strUrl;
                        if (cloudICP.config.systemType.includes('arm')) {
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
                    var strUrl;
                        if (cloudICP.config.systemType.includes('arm')) {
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
            printLog(data, true);
        }
    }
    
    var notifyMediaDataFunc = function(event) {
        if (!cloudICP.config.isDownloadMediaData) {
            return;
        }
        const values = Object.values(event.value?.data);
        const rawBuffer = new Uint8Array(values);
        if (event.value?.isdn == cloudICP.userInfo["isdn"]) {
            cloudICP.pcmChunksCaller.push(rawBuffer);
        } else {
            cloudICP.pcmChunksCallee.push(rawBuffer);
        }
    }

    registerVoiceNotifyEvent(func)
    registerVideoNotifyEvent(func)
    registerGroupCallNotifyEvent(func)
    registerGroupNotifyEvent(func)
    registerMsNotifyEvent(func)
    registerGisNotifyEvent(func)
    registerResourceNotifyEvent(func);
    registerModuleNotifyEvent(func);
    registerPhoneConfNotifyEvent(func)
    registerMSPNotifyEvent(func);
    registerAINotifyEvent(func);
    registerMSPNotifyNotifyMediaDataEvent(notifyMediaDataFunc);

}

// 语音通知
function registerVoiceNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDialOutProceeding", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDialOutRinging", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnCallConnect", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDialOutFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnCallRelease", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDialInRinging", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnConnectProceeding", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHalfDialConnectProceeding", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStartRecvHalfDial", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStopRecvHalfDial", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTransferReject", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTransferAccept", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTransferSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTransferFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTransferNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnCancelTransferFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnCancelTransferSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHalfDuplexPTTAccept", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHalfDialFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnBreakOffFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnBreakOffSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHalfDialSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStartDiscreetlistenSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStartDiscreetlistenFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStopDiscreetlistenSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnStopDiscreetlistenFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDiscreetlistenStart", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnDiscreetlistenStop", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHoldSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnHoldFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnUnholdSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnUnholdFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnInterceptSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnInterceptFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnCallException", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnReceiveDTMF", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "MRSInfoNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnLinkedPhoneNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnTalkingPrempted", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VoiceNotify", "eventName": "OnSpeech2Text", "callback": func});
}

// 视频通知
function registerVideoNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnVideoDispatchRequest", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnVideoDispatchFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnVideoDispatchSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnVideoDispatchStatusNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnCancelVideoDispatchSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnCancelVideoDispatchFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnStartVideoUploadWallSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnStartVideoUploadWallFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnStopVideoUploadWallSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"VideoNotify", "eventName": "OnStopVideoUploadWallFailure", "callback": func});
}

// 组呼通知
function registerGroupCallNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnGroupCallStatusNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTStart", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTIdle", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTRecv", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallStart", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallStop", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallRelease", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallJoinNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnAddTalkingGroupTempUserSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnAddTalkingGroupTempUserFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnTalkingGourpEmergencyCallStart", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnQueryPDTGroupSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnQueryPDTGroupFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnSetListenGroupSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "OnSetListenGroupFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupCallNotify", "eventName": "GroupMRSInfoNotify", "callback": func});
}

// 群组通知
function registerGroupNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupStatusChange", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChange", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChange", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupChangeSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnChangePatchGroupFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnPatchGroupStatusChange", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnPatchGroupMemberChange", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChangeFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnDynamicGroupOptFailed", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnPatchGroupOptFailed", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnChangePatchGroupMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChangeFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GroupNotify", "eventName": "OnExternalAddressBookChange", "callback": func});
}

// 短彩信通知
function registerMsNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnSendDispSMSResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnRecvDispSMSNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnDispSMSModuleNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnSendDispMMSResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnRecvDispMMSNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnDispMMSModuleNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnRecvStateMsgNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MsNotify", "eventName": "OnSMSAck", "callback": func}); 
}

// GIS通知
function registerGisNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GisNotify", "eventName": "OnSubscribeGISResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GisNotify", "eventName": "OnUnSubscribeGISResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GisNotify", "eventName": "OnRecvGISNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"GisNotify", "eventName": "OnRecvGISTrackNotify", "callback": func});
}

// 资源通知
function registerResourceNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ResourceNotify", "eventName": "OnPushConnectSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ResourceNotify", "eventName": "OnPushConnectFail", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ResourceNotify", "eventName": "OnPushGetTokenFail", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ResourceNotify", "eventName": "ResultOfMappingBetweenIsdn2Gbid", "callback": func});
}

// 模块通知
function registerModuleNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnDisConnection", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnConnection", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnDispatchKickOutNotifyEvent", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnModifyPasswordNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnDeleteAccountNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnSetLinkedPhoneSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnSetLinkedPhoneFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnWebcodecsSupport", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"ModuleNotify", "eventName": "OnWebcodecsNotSupport", "callback": func});
}

// 会议通知
function registerPhoneConfNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCreateConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCreateConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnEndConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnEndConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnSubscribeConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnSubscribeConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnsubscribeConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnsubscribeConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfDialInRinging", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfDialOutRinging", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfConnect", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfRelease", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnMuteConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnMuteConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnSetSpokenMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnSetSpokenMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnMuteConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnMuteConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnBroadcastMixPictureSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnBroadcastMixPictureFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastMixPictureSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastMixPictureFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnBroadcastConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnBroadcastConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnWatchConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnWatchConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnWatchMixPictureSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnWatchMixPictureFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnHangupConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnHangupConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCallConfMemberSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnCallConfMemberFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnHoldConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnHoldConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnholdConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnUnholdConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfStatusNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfListByAttendeeResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryRecordURLByConfIDResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryVWallDisplayMatrixInfoResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfWallInfoResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnStartConfUploadWallSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnStartConfUploadWallFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnStopConfUploadWallSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnStopConfUploadWallFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnAddConfMembersSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnAddConfMembersFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryVDCAddressBookSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryVDCAddressBookFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfException", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnDelConfMembersSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnDelConfMembersFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfProxyFloorSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfProxyFloorFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryContinuousPresenceInfoResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnApplyFloor", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfSetChairmanSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfSetChairmanFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfProlongTimeSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfProlongTimeFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfLockVideoSourceSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfLockVideoSourceFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockVideoSourceSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockVideoSourceFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfLockConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfLockConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnRecvConfListNotifySuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnRecvConfListNotifyFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfereeAddressBookSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfereeAddressBookFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConferenceByIdSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConferenceByIdFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnModifyConfSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnModifyConfFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryCasConfInfosSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryCasConfInfosFailure", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryOrgTreeSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryOrgTreeFail", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryAreaOrgInfoSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryAreaOrgInfoFail", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfURLSuccess", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"PhoneConfNotify", "eventName": "OnQueryConfURLFailure", "callback": func});
}

// MSP通知
function registerMSPNotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnGetSoundDeviceResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnGetVolumeResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnSetVolumeResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnSetRingVolumeResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMuteSpeakerResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnUnmuteSpeakerResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMuteMicResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnUnmuteMicResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnQuerySoundDeviceResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnAssignSoundDeviceResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnSendToDTMFResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnVDMStatusNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnGetResolutionResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnHideVideoWindowResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnWindowOnTopResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnWindowDragEnableResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnWindowShowBorderResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnWindowOperateNotify", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnUpdateMsp", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnCreateWindowResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnDestroyWindowResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMspInstallRunStatus", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnSetMediaModeResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnDownloadProgressEvent", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnInstallMspEvent", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnUpgradeMspVersionResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnVideoRotate", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnQueryVideoInfoResult", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMspVideoMpvWindowRequest", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "OnMspFilterLimit", "callback": func});
    
}

// MSP通知，透传音视频数据给上层用户，这里用于调测，缓存数据存储demo页面下载，确认数据是否正常。
function registerMSPNotifyNotifyMediaDataEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"MSPNotify", "eventName": "onMediaNotify", "callback": func});
}

// AI通知
function registerAINotifyEvent(func) {
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"AINotify", "eventName": "OnAIAbstract", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"AINotify", "eventName": "OnAIChat", "callback": func});
    sendMsg2ShareWorker(MessageType.EVENT, ReqEnum.REGISTER.EVENTREGISTER, {"eventType":"AINotify", "eventName": "OnAIConf2Text", "callback": func});
}

var config = {
	...Config,   
    mediaType: "2",
    mspVersion: "2.0",
    isDemo: true,
    isRegister: false,
    "sdkStatusNotify" : function(data){
        var date = getCurrentDate();//new Date().format("yyyy-MM-dd hh:mm:ss");
        var showData = {};

        // demo页面打印初始化注册信息
        if (data["isDemo"] == true) {
            // 缓存mdcip
            if (typeof data["mdcip"] != 'undefined' && data["mdcip"] != undefined) {
                config["mdcip"] = data["mdcip"];
                delete data["mdcip"];
            }
            const allowedFields = [
                "serverAddress", "serverHttpPort", "serverWSPort", "debugMode", "ringFlag",
                "mode", "ssl_enable", "HDVideoMode", "videoConfLocalWindow", "demo_wssflow_enable",
                "isOpenEventHandle", "decodeType", "isDownloadMediaData", "websocketLinkCheckEnable",
                "mediaType", "mspVersion", "isDemo", "isRegister", "systemType", "serverDomain",
                "localMediaServiceWSPort", "localMediaDataServiceWSPort", "localDeamonServiceWSPort",
                "sdkServerHttpTimeout", "cameraInfo", "videoResizeMode", "localMediaServiceAudioPort",
                "localMediaServiceVideoPort", "mrsServerIP", "localRecordPath", "localRecordMinDiskCap"
            ];
            if (data.serverAddress) {
                showData = Object.fromEntries(
                        allowedFields.map(key => [key, data[key]]).filter(([_, val]) => val !== undefined)
                    );
            }
        } else {
            showData = data;
        }
        $('#log-area').val($('#log-area').val() + '[' + date + '] SDK Status Nofity : ' + JSON.stringify(showData) + '\n');
        $('#log-area').scrollTop($('#log-area')[0].scrollHeight);    
    }
} //window 弹窗模式 wssflow 内嵌推流模式 

var icp = new ICPSDK(config);