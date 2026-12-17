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
        cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnVDMStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupStatusChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupFixedMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupTerminalMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupStateChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupOptFailed", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupStateChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChangeFailure", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnDisConnection", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnGroupCallStatusNotify", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChange", "callback": func});
        cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnRecvStateMsgNotify", "callback": func});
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
            cloudICP.dispatch.event.register(MessageType.REQUEST, ReqEnum.WEBSOCKET.CHANGEMDCIP, param)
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
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUserStatusNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDialOutProceeding", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDialOutRinging", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCallConnect", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDialOutFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCallRelease", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDialInRinging", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnConnectProceeding", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHalfDialConnectProceeding", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStartRecvHalfDial", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStopRecvHalfDial", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTransferReject", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTransferAccept", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTransferSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTransferFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTransferNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCancelTransferFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCancelTransferSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHalfDuplexPTTAccept", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHalfDialFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnBreakOffFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnBreakOffSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHalfDialSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStartDiscreetlistenSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStartDiscreetlistenFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStopDiscreetlistenSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnStopDiscreetlistenFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDiscreetlistenStart", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnDiscreetlistenStop", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHoldSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnHoldFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUnholdSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnUnholdFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnInterceptSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnInterceptFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnCallException", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnReceiveDTMF", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "MRSInfoNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnLinkedPhoneNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnTalkingPrempted", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VoiceNotify", "eventName": "OnSpeech2Text", "callback": func});
}

// 视频通知
function registerVideoNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnVideoDispatchRequest", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnVideoDispatchFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnVideoDispatchSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnVideoDispatchStatusNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnCancelVideoDispatchSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnCancelVideoDispatchFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnStartVideoUploadWallSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnStartVideoUploadWallFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnStopVideoUploadWallSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"VideoNotify", "eventName": "OnStopVideoUploadWallFailure", "callback": func});
}

// 组呼通知
function registerGroupCallNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnGroupCallStatusNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTStart", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTIdle", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTRecv", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallStart", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallStop", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallRelease", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallPTTFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGroupCallJoinNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnAddTalkingGroupTempUserSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnAddTalkingGroupTempUserFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnTalkingGourpEmergencyCallStart", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnQueryPDTGroupSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnQueryPDTGroupFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnSetListenGroupSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "OnSetListenGroupFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupCallNotify", "eventName": "GroupMRSInfoNotify", "callback": func});
}

// 群组通知
function registerGroupNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupStatusChange", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChange", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChange", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupChangeSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnChangePatchGroupFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupStatusChange", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupMemberChange", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupMemberChangeFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnDynamicGroupOptFailed", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnPatchGroupOptFailed", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnChangePatchGroupMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnTalkingGroupMemberChangeFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GroupNotify", "eventName": "OnExternalAddressBookChange", "callback": func});
}

// 短彩信通知
function registerMsNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnSendDispSMSResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnRecvDispSMSNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnDispSMSModuleNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnSendDispMMSResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnRecvDispMMSNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnDispMMSModuleNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnRecvStateMsgNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MsNotify", "eventName": "OnSMSAck", "callback": func}); 
}

// GIS通知
function registerGisNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"GisNotify", "eventName": "OnSubscribeGISResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GisNotify", "eventName": "OnUnSubscribeGISResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GisNotify", "eventName": "OnRecvGISNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"GisNotify", "eventName": "OnRecvGISTrackNotify", "callback": func});
}

// 资源通知
function registerResourceNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"ResourceNotify", "eventName": "OnPushConnectSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ResourceNotify", "eventName": "OnPushConnectFail", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ResourceNotify", "eventName": "OnPushGetTokenFail", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ResourceNotify", "eventName": "ResultOfMappingBetweenIsdn2Gbid", "callback": func});
}

// 模块通知
function registerModuleNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnDisConnection", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnConnection", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnDispatchKickOutNotifyEvent", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnModifyPasswordNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnDeleteAccountNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnSetLinkedPhoneSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnSetLinkedPhoneFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnWebcodecsSupport", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"ModuleNotify", "eventName": "OnWebcodecsNotSupport", "callback": func});
}

// 会议通知
function registerPhoneConfNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCreateConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCreateConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnEndConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnEndConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnSubscribeConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnSubscribeConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnsubscribeConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnsubscribeConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfDialInRinging", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfDialOutRinging", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfConnect", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfRelease", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnMuteConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnMuteConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnSetSpokenMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnSetSpokenMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnMuteConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnMuteConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnmuteConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnBroadcastMixPictureSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnBroadcastMixPictureFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastMixPictureSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastMixPictureFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnBroadcastConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCancelBroadcastConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnBroadcastConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnWatchConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnWatchConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnWatchMixPictureSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnWatchMixPictureFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnHangupConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnHangupConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCallConfMemberSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnCallConfMemberFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnHoldConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnHoldConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnholdConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnUnholdConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfStatusNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfListByAttendeeResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryRecordURLByConfIDResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryVWallDisplayMatrixInfoResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfWallInfoResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnStartConfUploadWallSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnStartConfUploadWallFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnStopConfUploadWallSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnStopConfUploadWallFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnAddConfMembersSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnAddConfMembersFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryVDCAddressBookSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryVDCAddressBookFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfException", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnDelConfMembersSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnDelConfMembersFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfProxyFloorSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfProxyFloorFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryContinuousPresenceInfoResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnApplyFloor", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfSetChairmanSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfSetChairmanFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfProlongTimeSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfProlongTimeFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfLockVideoSourceSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfLockVideoSourceFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockVideoSourceSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockVideoSourceFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfLockConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfLockConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnConfUnLockConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnRecvConfListNotifySuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnRecvConfListNotifyFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfereeAddressBookSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfereeAddressBookFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConferenceByIdSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConferenceByIdFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnModifyConfSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnModifyConfFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryCasConfInfosSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryCasConfInfosFailure", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryOrgTreeSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryOrgTreeFail", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryAreaOrgInfoSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryAreaOrgInfoFail", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfURLSuccess", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"PhoneConfNotify", "eventName": "OnQueryConfURLFailure", "callback": func});
}

// MSP通知
function registerMSPNotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnGetSoundDeviceResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnGetVolumeResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnSetVolumeResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnSetRingVolumeResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMuteSpeakerResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnUnmuteSpeakerResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMuteMicResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnUnmuteMicResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnQuerySoundDeviceResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnAssignSoundDeviceResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnSendToDTMFResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnVDMStatusNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnGetResolutionResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnHideVideoWindowResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnWindowOnTopResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnWindowDragEnableResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnWindowShowBorderResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnWindowOperateNotify", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnUpdateMsp", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnCreateWindowResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnDestroyWindowResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMspInstallRunStatus", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnSetMediaModeResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnDownloadProgressEvent", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnInstallMspEvent", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnUpgradeMspVersionResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnVideoRotate", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnQueryVideoInfoResult", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMspVideoMpvWindowRequest", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "OnMspFilterLimit", "callback": func});
    
}

// MSP通知，透传音视频数据给上层用户，这里用于调测，缓存数据存储demo页面下载，确认数据是否正常。
function registerMSPNotifyNotifyMediaDataEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"MSPNotify", "eventName": "onMediaNotify", "callback": func});
}

// AI通知
function registerAINotifyEvent(func) {
    cloudICP.dispatch.event.register({"eventType":"AINotify", "eventName": "OnAIAbstract", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"AINotify", "eventName": "OnAIChat", "callback": func});
    cloudICP.dispatch.event.register({"eventType":"AINotify", "eventName": "OnAIConf2Text", "callback": func});
}

/**
 * 免插件视频轮巡
 * 策略：
 *   1. 启动：每隔 1s 逐路向独立的 pollCell 容器拉起 monitorVideo，
 *      避免整组同时加载 wasm 造成 load timeout；
 *   2. 到间隔：先释放当前整组（按容器 pollCell 从 _mediaWssMap 反查 cid），
 *      等旧条目清理完成后再整组重新拉起；
 *   3. 停止：清定时器并释放当前整组，不再重开。
 * 说明：轮巡使用独立的 pollCell 容器，不复用 .video-box，避免被悬浮窗逻辑接管。
 */
(function () {
    var DEFAULT_CELL_COUNT = 16; // 默认轮巡路数
    var cellCount = DEFAULT_CELL_COUNT; // 当前轮巡路数，由“路数”输入框决定
    var MAX_CELL_COUNT = 16;     // 路数上限
    var DEFAULT_INTERVAL = 60;   // 默认轮巡间隔（秒）
    var START_STAGGER = 1000;    // 逐路错峰启动间隔
    var START_TIMEOUT = 8000;    // 最后一路上报后，整组下发最长等待时间
    var RELEASE_TIMEOUT = 3000;  // 整组释放最长等待时间
    var RESTART_DELAY = 300;     // 重开前轮询旧 cid 是否已清理的间隔
    var RESTART_WAIT_MAX = 6000; // 等待旧 cid 从 _mediaWssMap 清理的最长时间
    var MIN_INTERVAL = 5;

    var state = 'idle';          // idle | starting | running | stopping
    var active = false;          // 是否处于“已启动”状态（包含整组重开的等待窗口）
    var isdns = [];
    var interval = DEFAULT_INTERVAL;
    var fmt = '1080P';
    var cycle = 0;
    var pending = 0;
    var groupTimer = null;
    var countdownTimer = null;
    var countdownLeft = 0;
    var restartTimer = null;
    var stoppingToRestart = false;

    function byId(id) { return document.getElementById(id); }

    function setStatus(text) {
        var el = byId('poll-status');
        if (el) el.textContent = text;
    }

    function setCountdown(text) {
        var el = byId('poll-countdown');
        if (el) el.textContent = text;
    }

    function updateButtons() {
        var startBtn = byId('poll-start-btn');
        var stopBtn = byId('poll-stop-btn');
        var countInput = byId('poll-count');
        if (startBtn) startBtn.disabled = active;
        if (stopBtn) stopBtn.disabled = !active;
        if (countInput) countInput.disabled = active || state !== 'idle';
    }

    function cellEl(index) { return byId('pollCell' + (index + 1)); }

    function setCellLabel(index, text) {
        var el = cellEl(index);
        if (!el) return;
        var label = el.querySelector('.poll-cell-label');
        if (label) label.textContent = text;
    }

    function setCellStatus(index, text, playing) {
        var el = cellEl(index);
        if (!el) return;
        var status = el.querySelector('.poll-cell-status');
        if (status) {
            status.textContent = text;
            status.title = text;
        }
        if (playing) el.classList.add('is-playing');
        else el.classList.remove('is-playing');
    }

    function resetCells() {
        for (var i = 0; i < cellCount; i++) {
            setCellLabel(i, String(i + 1));
            setCellStatus(i, '空闲', false);
        }
    }

    function readCellCount() {
        var el = byId('poll-count');
        var n = parseInt(el ? el.value : '', 10);
        if (isNaN(n)) return DEFAULT_CELL_COUNT;
        if (n < 1) return 1;
        return n > MAX_CELL_COUNT ? MAX_CELL_COUNT : n;
    }

    // 按当前路数重建宫格：只在停止状态调用，避免删除正在播放的容器
    // 列数按“尽量少行”取：1~2 路按路数分列，3~9 路 3 列，10~16 路 4 列
    function ensureGrid() {
        var grid = byId('poll-grid');
        if (!grid) return;
        var cols = cellCount <= 2 ? cellCount : (cellCount > 9 ? 4 : 3);
        grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
        if (grid.children.length === cellCount) return;
        var html = '';
        for (var i = 0; i < cellCount; i++) {
            html += '<div id="pollCell' + (i + 1) + '" class="poll-cell">' +
                '<span class="poll-cell-label">' + (i + 1) + '</span>' +
                '<span class="poll-cell-status">空闲</span></div>';
        }
        grid.innerHTML = html;
    }

    // 套用默认轮巡间隔（60s）
    function applyDefaultInterval() {
        var el = byId('poll-interval');
        if (el) el.value = DEFAULT_INTERVAL;
    }

    // 同步路数与格子；resetInterval 只在用户手动切换路数时为 true，进入面板/刷新不覆盖手改值
    function syncCells(resetInterval) {
        if (active || state !== 'idle') return;
        cellCount = readCellCount();
        if (resetInterval) applyDefaultInterval();
        ensureGrid();
        resetCells();
        setCountdown('');
        setStatus('空闲');
    }

    function readConfig() {
        cellCount = readCellCount();
        var isdnInput = byId('poll-isdns');
        var raw = isdnInput ? String(isdnInput.value) : '';
        // 兼容英文/中文逗号、空格和换行
        var list = raw.split(/[,，\s]+/).filter(function (item) { return !!item; });
        if (list.length !== cellCount) {
            setStatus('请按 ' + cellCount + ' 路输入 ' + cellCount + ' 个 ISDN，当前 ' + list.length + ' 个');
            return false;
        }
        var seen = {};
        for (var i = 0; i < list.length; i++) {
            if (seen[list[i]]) {
                setStatus('ISDN 重复：' + list[i]);
                return false;
            }
            seen[list[i]] = true;
        }

        var intervalInput = byId('poll-interval');
        var iv = parseInt(intervalInput ? intervalInput.value : '', 10);
        if (isNaN(iv) || iv < MIN_INTERVAL) {
            setStatus('轮巡间隔不能小于 ' + MIN_INTERVAL + ' 秒');
            return false;
        }

        var fmtSelect = byId('poll-fmt');
        var f = fmtSelect && fmtSelect.value ? fmtSelect.value : '1080P';

        isdns = list;
        interval = iv;
        fmt = f;
        return true;
    }

    // 免插件模式下 SDK 用 _mediaWssMap 维护 cid -> { playerContainerID, player, ... }，
    // 这里按轮巡容器 pollCell1~16 反查 cid（cloudICP.util 在免插件构建中没有 callStatusMgr）。
    function collectPollCids() {
        var cids = [];
        try {
            if (typeof _mediaWssMap === 'undefined' || !_mediaWssMap || typeof _mediaWssMap.forEach !== 'function') {
                return cids;
            }
            _mediaWssMap.forEach(function (item, cid) {
                if (item && typeof item.playerContainerID === 'string' && item.playerContainerID.indexOf('pollCell') === 0) {
                    cids.push(cid);
                }
            });
        } catch (e) {
            console.warn('collectPollCids failed:', e);
        }
        return cids;
    }

    function monitorCell(index) {
        var isdn = isdns[index];
        setCellLabel(index, isdn);
        setCellStatus(index, '连接中', false);
        try {
            cloudICP.dispatch.video.monitorVideo({
                to: isdn,
                playerContainerID: 'pollCell' + (index + 1),
                monitorParam: {
                    fmt: fmt,
                    mute: '0',
                    confirm: '0',
                    camera: '0',
                    mode: 'wssflow',
                    videooffer: '3',
                    videoResizeMode: 0
                },
                runPolling: true,
                callback: function (data) {
                    var rsp = data && data.rsp !== undefined ? String(data.rsp) : '';
                    if (rsp === '0') {
                        setCellStatus(index, '监控中', true);
                    } else {
                        setCellStatus(index, '失败 ' + rsp + (data && data.desc ? '：' + data.desc : ''), false);
                    }
                    cellDone();
                }
            });
        } catch (e) {
            setCellStatus(index, '异常：' + e.message, false);
            cellDone();
        }
    }

    // 一路下发结束（成功/失败/异常/停止跳过）统一计数，归零后结束本组启动
    function cellDone() {
        pending--;
        if (pending <= 0) finishStart();
    }

    function monitorAll() {
        state = 'starting';
        updateButtons();
        cycle++;
        pending = cellCount;
        setStatus('正在拉起第 ' + cycle + ' 轮 ' + cellCount + ' 路...');
        setCountdown('');
        if (groupTimer) clearTimeout(groupTimer);
        groupTimer = setTimeout(function () {
            groupTimer = null;
            finishStart();
        }, (cellCount - 1) * START_STAGGER + START_TIMEOUT);

        for (var i = 0; i < cellCount; i++) {
            (function (index, delay) {
                setTimeout(function () {
                    if (!active) {
                        // 停止时不再继续拉起剩余的格子，等计数归零后统一释放
                        cellDone();
                        return;
                    }
                    monitorCell(index);
                }, delay);
            })(i, i * START_STAGGER);
        }
    }

    function finishStart() {
        if (state !== 'starting') return;
        if (groupTimer) {
            clearTimeout(groupTimer);
            groupTimer = null;
        }
        if (!active) {
            releaseAll(false);
            return;
        }
        state = 'running';
        updateButtons();
        setStatus('轮巡中：第 ' + cycle + ' 轮');
        startCountdown();
    }

    function startCountdown() {
        stopCountdownTimer();
        countdownLeft = interval;
        setCountdown('距整组重开 ' + countdownLeft + 's');
        countdownTimer = setInterval(function () {
            countdownLeft--;
            if (countdownLeft > 0) {
                setCountdown('距整组重开 ' + countdownLeft + 's');
                return;
            }
            stopCountdownTimer();
            setCountdown('');
            if (state === 'running' && active) releaseAll(true);
        }, 1000);
    }

    function stopCountdownTimer() {
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
    }

    function releaseAll(restart) {
        var shouldRestart = !!restart && active;
        stoppingToRestart = shouldRestart;
        state = 'stopping';
        updateButtons();
        stopCountdownTimer();
        setCountdown('');
        setStatus(shouldRestart ? ('正在释放第 ' + cycle + ' 轮 ' + cellCount + ' 路...') : '正在停止轮巡...');

        var cids = collectPollCids();

        if (cids.length === 0) {
            finishRelease();
            return;
        }

        var left = cids.length;
        var finished = false;
        var done = function () {
            if (finished) return;
            left--;
            if (left <= 0) {
                finished = true;
                finishRelease();
            }
        };
        if (groupTimer) clearTimeout(groupTimer);
        groupTimer = setTimeout(function () {
            groupTimer = null;
            if (!finished) {
                finished = true;
                finishRelease();
            }
        }, RELEASE_TIMEOUT);

        cids.forEach(function (cid) {
            try {
                cloudICP.dispatch.video.release({ cid: cid, callback: done });
            } catch (e) {
                console.warn('release failed, cid:', cid, e);
                done();
            }
        });
    }

    function finishRelease() {
        if (groupTimer) {
            clearTimeout(groupTimer);
            groupTimer = null;
        }
        var restart = stoppingToRestart && active;
        stoppingToRestart = false;

        for (var i = 0; i < cellCount; i++) {
            setCellStatus(i, restart ? '待重新拉起' : '已停止', false);
        }

        if (!restart) {
            state = 'idle';
            setStatus('已停止');
            setCountdown('');
            updateButtons();
            return;
        }

        state = 'idle';
        setStatus('第 ' + cycle + ' 轮已释放，准备重新拉起...');
        waitRestart(Date.now());
    }

    // release 回调只代表信令成功，媒体面 cid 条目可能稍后才从 _mediaWssMap 清理；
    // 等 pollCell 条目清空再重开，避免 monitorVideo 因容器仍被占用直接返回 -2。
    function waitRestart(startAt) {
        if (!active || state !== 'idle') {
            restartTimer = null;
            return;
        }
        if (collectPollCids().length === 0 || Date.now() - startAt >= RESTART_WAIT_MAX) {
            restartTimer = null;
            monitorAll();
            return;
        }
        restartTimer = setTimeout(function () {
            waitRestart(startAt);
        }, RESTART_DELAY);
    }

    function startPolling() {
        if (active || state !== 'idle') return;
        if (!readConfig()) return;
        ensureGrid();
        active = true;
        cycle = 0;
        resetCells();
        updateButtons();
        monitorAll();
    }

    function stopPolling() {
        if (!active) return;
        active = false;
        stopCountdownTimer();
        if (restartTimer) {
            clearTimeout(restartTimer);
            restartTimer = null;
        }
        if (state === 'starting') {
            // 等本轮下发结束，finishStart 检测到 active=false 后会统一释放
            setStatus('正在停止轮巡（等待本组下发结束）...');
            setCountdown('');
            updateButtons();
            return;
        }
        if (state === 'running') {
            releaseAll(false);
            return;
        }
        if (state === 'stopping') {
            stoppingToRestart = false;
            updateButtons();
            return;
        }
        // idle：可能正处于整组重开的等待窗口
        for (var i = 0; i < cellCount; i++) setCellStatus(i, '已停止', false);
        setStatus('已停止');
        setCountdown('');
        updateButtons();
    }

    // 视频轮巡与普通接口界面互斥显示：点“视频轮巡”只显示轮巡框，点其他接口恢复原界面
    var ORIGINAL_BLOCK_SELECTORS = ['#normal-input-block', '#response-card', '.interface-title'];

    function setOriginalBlocksVisible(visible) {
        for (var i = 0; i < ORIGINAL_BLOCK_SELECTORS.length; i++) {
            var el = document.querySelector(ORIGINAL_BLOCK_SELECTORS[i]);
            if (el) el.style.display = visible ? '' : 'none';
        }
    }

    // videoPoll 已作为普通接口加入 dataset，菜单点击、选中高亮、登录/改密块显隐
    // 全部由 uiManager 的 .fakelink 处理器统一处理，这里只负责面板与接口界面的互斥显隐。
    function enterPollMode() {
        var panel = byId('video-poll-panel');
        if (!panel) return;
        // 进入轮巡先按当前路数准备好格子（默认 16 路），不覆盖手改的间隔
        syncCells(false);
        setOriginalBlocksVisible(false);
        panel.style.display = 'block';
    }

    function exitPollMode() {
        var panel = byId('video-poll-panel');
        if (!panel || panel.style.display === 'none') return;
        panel.style.display = 'none';
        setOriginalBlocksVisible(true);
    }

    function syncPollMode() {
        if (uiManager && uiManager.currentInterface === 'videoPoll') {
            enterPollMode();
        } else {
            exitPollMode();
        }
    }

    function bind() {
        var startBtn = byId('poll-start-btn');
        var stopBtn = byId('poll-stop-btn');
        if (startBtn) startBtn.addEventListener('click', startPolling);
        if (stopBtn) stopBtn.addEventListener('click', stopPolling);
        var countInput = byId('poll-count');
        // 只有用户手动改路数（change 事件）才重置为默认间隔
        if (countInput) countInput.addEventListener('change', function () { syncCells(true); });
        // 接口切换（含语言切换）都会派发 trigger-refresh-event，按当前接口同步轮巡面板
        document.addEventListener('trigger-refresh-event', syncPollMode);
        syncPollMode();
        updateButtons();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }
})();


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
