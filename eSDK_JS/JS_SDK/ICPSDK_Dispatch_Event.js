function ICPSDK_Dispatch_Event() {
	this.EVENT_LIST = {
		"VoiceNotify": {
			"OnUserStatusNotify": this.printEvent,
			"OnDialOutProceeding": this.printEvent,
			"OnDialOutRinging": this.printEvent,
			"OnCallConnect": this.printEvent,
			"OnDialOutFailure": this.printEvent,
			"OnCallRelease": this.printEvent,
			"OnDialInRinging": this.printEvent,
			"OnConnectProceeding": this.printEvent,
			"OnHalfDialConnectProceeding": this.printEvent,
			"OnStartRecvHalfDial": this.printEvent,
			"OnStopRecvHalfDial": this.printEvent,
			"OnTransferReject": this.printEvent,
			"OnTransferAccept": this.printEvent,
			"OnTransferSuccess": this.printEvent,
			"OnTransferFailure": this.printEvent,
			"OnTransferNotify": this.printEvent,
			"OnTalkingEmergencyCallStart": this.printEvent,
			"OnCancelTransferFailure": this.printEvent,
			"OnCancelTransferSuccess": this.printEvent,
			"OnHalfDuplexPTTAccept": this.printEvent,
			"OnHalfDialFailure": this.printEvent,
			"OnBreakOffFailure": this.printEvent,
			"OnBreakOffSuccess": this.printEvent,
			"OnHalfDialSuccess": this.printEvent,
			"OnStartDiscreetlistenSuccess": this.printEvent,
			"OnStartDiscreetlistenFailure": this.printEvent,
			"OnStopDiscreetlistenSuccess": this.printEvent,
			"OnStopDiscreetlistenFailure": this.printEvent,
			"OnDiscreetlistenStart": this.printEvent,
			"OnDiscreetlistenStop": this.printEvent,
			"OnHoldSuccess": this.printEvent,
			"OnHoldFailure": this.printEvent,
			"OnUnholdSuccess": this.printEvent,
			"OnUnholdFailure": this.printEvent,
			"OnInterceptSuccess": this.printEvent,
			"OnInterceptFailure": this.printEvent,
			"OnCallException": this.printEvent,
			"OnReceiveDTMF": this.printEvent,
			"MRSInfoNotify": this.printEvent,
			"OnLinkedPhoneNotify": this.printEvent,
			"PSTNBroadcastOnceSendOverNotify": this.printEvent,
			"OnTalkingPrempted": this.printEvent,
			"OnSpeech2Text": this.printEvent,
		},
		"VideoNotify": {
			"OnVideoDispatchRequest": this.printEvent,
			"OnVideoDispatchFailure": this.printEvent,
			"OnVideoDispatchSuccess": this.printEvent,
			"OnVideoDispatchStatusNotify": this.printEvent,
			"OnCancelVideoDispatchSuccess": this.printEvent,
			"OnCancelVideoDispatchFailure": this.printEvent,
			"OnStartVideoUploadWallSuccess": this.printEvent,
			"OnStartVideoUploadWallFailure": this.printEvent,
			"OnStopVideoUploadWallSuccess": this.printEvent,
			"OnStopVideoUploadWallFailure": this.printEvent,
		},
		"GroupCallNotify": {
			"OnGroupCallStatusNotify": this.printEvent,
			"OnTalkingGroupCallFailure": this.printEvent,
			"OnTalkingGroupCallPTTStart": this.printEvent,
			"OnTalkingGroupCallPTTNotify": this.printEvent,
			"OnTalkingGroupCallPTTSuccess": this.printEvent,
			"OnTalkingGroupCallPTTIdle": this.printEvent,
			"OnTalkingGroupCallPTTRecv": this.printEvent,
			"OnTalkingGroupCallStart": this.printEvent,
			"OnTalkingGroupCallStop": this.printEvent,
			"OnTalkingGroupCallRelease": this.printEvent,
			"OnTalkingGroupCallPTTFailure": this.printEvent,
			"OnTalkingGroupCallJoinNotify": this.printEvent,
			"OnAddTalkingGroupTempUserSuccess": this.printEvent,
			"OnAddTalkingGroupTempUserFailure": this.printEvent,
			"OnTalkingGourpEmergencyCallStart": this.printEvent,
			"OnTalkingGroupEmergencyCallUpdate": this.printEvent,
			"OnQueryPDTGroupSuccess": this.printEvent,
			"OnQueryPDTGroupFailure": this.printEvent,
			"OnSetListenGroupSuccess": this.printEvent,
			"OnSetListenGroupFailure": this.printEvent,
			"GroupMRSInfoNotify": this.printEvent,
		},
		"GroupNotify": {
			"OnTalkingGroupStatusChange": this.printEvent,
			"OnTalkingGroupMemberChange": this.printEvent,
			"OnDynamicGroupMemberChange": this.printEvent,
			"OnDynamicGroupChangeSuccess": this.printEvent,
			"OnChangePatchGroupFailure": this.printEvent,
			"OnPatchGroupStatusChange": this.printEvent,
			"OnPatchGroupMemberChange": this.printEvent,
			"OnDynamicGroupMemberChangeFailure": this.printEvent,
			"OnDynamicGroupOptFailed": this.printEvent,
			"OnPatchGroupOptFailed": this.printEvent,
			"OnPatchGroupOptSuccess": this.printEvent,
			"OnChangePatchGroupMemberFailure": this.printEvent,
			"OnChangePatchGroupMemberSucess": this.printEvent,
			"OnTalkingGroupMemberChangeFailure": this.printEvent,
			"OnExternalAddressBookChange": this.printEvent
		},
		"MsNotify": {
			"OnSendDispSMSResult": this.printEvent,
			"OnRecvDispSMSNotify": this.printEvent,
			"OnDispSMSModuleNotify": this.printEvent,
			"OnSendDispMMSResult": this.printEvent,
			"OnRecvDispMMSNotify": this.printEvent,
			"OnDispMMSModuleNotify": this.printEvent,
			"OnRecvStateMsgNotify": this.printEvent,
			"OnSMSAck": this.printEvent
		},
		"GisNotify": {
			"OnSubscribeGISResult": this.printEvent,
			"OnUnSubscribeGISResult": this.printEvent,
			"OnRecvGISNotify": this.printEvent,
			"OnRecvGISTrackNotify": this.printEvent
		},
		"BroadcastInfoNotify": {
			"OnStartCallResult": this.printEvent,
			"OnEndCallResult": this.printEvent,
			"OnQueryBroadcastInfoListNotify": this.printEvent
		},
		"ResourceNotify": {
			"OnPushConnectSuccess": this.printEvent,
			"OnPushConnectFail": this.printEvent,
			"OnPushGetTokenFail": this.printEvent,
			"ResultOfMappingBetweenIsdn2Gbid": this.printEvent
		},
		"ModuleNotify": {
			"OnDisConnection": this.printEvent,
			"OnConnection": this.printEvent,
			"OnDispatchKickOutNotifyEvent": this.printEvent,
			"OnModifyPasswordNotify": this.printEvent,
			"OnDeleteAccountNotify": this.printEvent,
			"OnSetLinkedPhoneSuccess": this.printEvent,
			"OnSetLinkedPhoneFailure": this.printEvent,
			"OnWebcodecsSupport": this.printEvent,
			"OnWebcodecsNotSupport": this.printEvent
		},
		"PhoneConfNotify": {
			"OnCreateConfSuccess": this.printEvent,
			"OnCreateConfFailure": this.printEvent,
			"OnEndConfSuccess": this.printEvent,
			"OnEndConfFailure": this.printEvent,
			"OnSubscribeConfSuccess": this.printEvent,
			"OnSubscribeConfFailure": this.printEvent,
			"OnUnsubscribeConfSuccess": this.printEvent,
			"OnUnsubscribeConfFailure": this.printEvent,
			"OnConfDialInRinging": this.printEvent,
			"OnConfDialOutRinging": this.printEvent,
			"OnConfConnect": this.printEvent,
			"OnConfRelease": this.printEvent,
			"OnConfFailure": this.printEvent,
			"OnMuteConfMemberSuccess": this.printEvent,
			"OnMuteConfMemberFailure": this.printEvent,
			"OnUnmuteConfMemberSuccess": this.printEvent,
			"OnUnmuteConfMemberFailure": this.printEvent,
			"OnSetSpokenMemberSuccess": this.printEvent,
			"OnSetSpokenMemberFailure": this.printEvent,
			"OnMuteConfSuccess": this.printEvent,
			"OnMuteConfFailure": this.printEvent,
			"OnUnmuteConfSuccess": this.printEvent,
			"OnUnmuteConfFailure": this.printEvent,
			"OnBroadcastMixPictureSuccess": this.printEvent,
			"OnBroadcastMixPictureFailure": this.printEvent,
			"OnCancelBroadcastMixPictureSuccess": this.printEvent,
			"OnCancelBroadcastMixPictureFailure": this.printEvent,
			"OnBroadcastConfMemberSuccess": this.printEvent,
			"OnBroadcastConfMemberFailure": this.printEvent,
			"OnCancelBroadcastConfMemberSuccess": this.printEvent,
			"OnCancelBroadcastConfMemberFailure": this.printEvent,
			"OnWatchConfMemberSuccess": this.printEvent,
			"OnWatchConfMemberFailure": this.printEvent,
			"OnConfTextTipsSuccess": this.printEvent,
			"OnConfTextTipsFailure": this.printEvent,
			"OnWatchMixPictureSuccess": this.printEvent,
			"OnWatchMixPictureFailure": this.printEvent,
			"OnHangupConfMemberSuccess": this.printEvent,
			"OnHangupConfMemberFailure": this.printEvent,
			"OnCallConfMemberSuccess": this.printEvent,
			"OnCallConfMemberFailure": this.printEvent,
			"OnHoldConfSuccess": this.printEvent,
			"OnHoldConfFailure": this.printEvent,
			"OnUnholdConfSuccess": this.printEvent,
			"OnUnholdConfFailure": this.printEvent,
			"OnConfStatusNotify": this.printEvent,
			"OnQueryConfListByAttendeeResult": this.printEvent,
			"OnQueryRecordURLByConfIDResult": this.printEvent,
			"OnQueryVWallDisplayMatrixInfoResult": this.printEvent,
			"OnQueryConfWallInfoResult": this.printEvent,
			"OnStartConfUploadWallSuccess": this.printEvent,
			"OnStartConfUploadWallFailure": this.printEvent,
			"OnStopConfUploadWallSuccess": this.printEvent,
			"OnStopConfUploadWallFailure": this.printEvent,
			"OnAddConfMembersSuccess": this.printEvent,
			"OnAddConfMembersFailure": this.printEvent,
			"OnQueryVDCAddressBookSuccess": this.printEvent,
			"OnQueryVDCAddressBookFailure": this.printEvent,
			"OnQueryConfereeAddressBookSuccess": this.printEvent,
			"OnQueryConfereeAddressBookFailure": this.printEvent,
			"OnConfException": this.printEvent,
			"OnDelConfMembersSuccess": this.printEvent,
			"OnDelConfMembersFailure": this.printEvent,
			"OnConfProxyFloorSuccess": this.printEvent,
			"OnConfProxyFloorFailure": this.printEvent,
			"OnQueryContinuousPresenceInfoResult": this.printEvent,
			"OnApplyFloor": this.printEvent,
			"OnConfSetChairmanSuccess": this.printEvent,
			"OnConfSetChairmanFailure": this.printEvent,
			"OnConfProlongTimeSuccess": this.printEvent,
			"OnConfProlongTimeFailure": this.printEvent,
			"OnConfLockVideoSourceSuccess": this.printEvent,
			"OnConfLockVideoSourceFailure": this.printEvent,
			"OnConfUnLockVideoSourceSuccess": this.printEvent,
			"OnConfUnLockVideoSourceFailure": this.printEvent,
			"OnConfLockConfSuccess": this.printEvent,
			"OnConfLockConfFailure": this.printEvent,
			"OnConfUnLockConfSuccess": this.printEvent,
			"OnConfUnLockConfFailure": this.printEvent,
			"OnRecvConfListNotifySuccess": this.printEvent,
			"OnRecvConfListNotifyFailure": this.printEvent,
			"OnQueryConferenceByIdSuccess": this.printEvent,
			"OnQueryConferenceByIdFailure": this.printEvent,
			"OnModifyConfSuccess": this.printEvent,
			"OnModifyConfFailure": this.printEvent,
			"OnQueryCasConfInfosSuccess": this.printEvent,
			"OnQueryCasConfInfosFailure": this.printEvent,
			"OnQueryOrgTreeSuccess": this.printEvent,
			"OnQueryOrgTreeFail": this.printEvent,
			"OnQueryAreaOrgInfoSuccess": this.printEvent,
			"OnQueryAreaOrgInfoFail": this.printEvent,
			"OnQueryConfURLSuccess": this.printEvent,
			"OnQueryConfURLFailure": this.printEvent,
			"OnRecvQueryConfInfoNotifySuccess": this.printEvent,
			"OnRecvQueryConfInfoNotifyFailure": this.printEvent,
		},
		"MSPNotify": {
			"OnGetSoundDeviceResult": this.printEvent,
			"OnGetVolumeResult": this.printEvent,
			"OnSetVolumeResult": this.printEvent,
			"OnSetRingVolumeResult": this.printEvent,
			"OnMuteSpeakerResult": this.printEvent,
			"OnUnmuteSpeakerResult": this.printEvent,
			"OnMuteMicResult": this.printEvent,
			"OnUnmuteMicResult": this.printEvent,
			"OnQuerySoundDeviceResult": this.printEvent,
			"OnAssignSoundDeviceResult": this.printEvent,
			"OnSendToDTMFResult": this.printEvent,
			"OnVDMStatusNotify": this.printEvent,
			"OnGetResolutionResult": this.printEvent,
			"OnHideVideoWindowResult": this.printEvent,
			"OnWindowOnTopResult": this.printEvent,
			"OnWindowDragEnableResult": this.printEvent,
			"OnWindowShowBorderResult": this.printEvent,
			"OnWindowOperateNotify": this.printEvent,
			"OnDownloadProgressEvent": this.printEvent,
			"OnInstallMspEvent": this.printEvent,
			"OnUpgradeMspVersionResult": this.printEvent,
			"OnUpdateMsp": this.printEvent,
			"OnCreateWindowResult": this.printEvent,
			"OnDestroyWindowResult": this.printEvent,
			"OnVideoStreamSPSEvent": this.printEvent,
			"OnStartLocalRecordEvent": this.printEvent,
			"OnStopLocalRecordEvent": this.printEvent,
			"OnMspInstallRunStatus": this.printEvent,
			"OnStartWindowShare": this.printEvent,
			"OnSetMediaModeResult": this.printEvent,
			"onMediaNotify": this.printEvent,
			"OnVideoRotate": this.printEvent,
			"OnQueryVideoInfoResult": this.printEvent,           
			"OnMspVideoMpvWindowRequest": this.printEvent,    
		    "OnMspFilterLimit": this.printEvent, 
		},
		"AINotify": {
			"OnAIAbstract": this.printEvent,
			"OnAIChat": this.printEvent,
			"OnAIConf2Text": this.printEvent
		}
	};
};

/**
 * 处理GIS的业务通知
 * @param event
 */
ICPSDK_Dispatch_Event.prototype.delGisNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var opt = event["opt"];
	if (undefined != opt) {
		delete event.opt;
	}

	if (opt == "sub") {
		// 订阅

		for (var item = 0; item < event["uelist"].length; item++) {
			if (event["uelist"][item]["rsp"] == "0" && !cloudICP.util.includes(cloudICP.dispatch.gis.subList, event[
				"uelist"][item]["isdn"])) {
				cloudICP.dispatch.gis.subList.push(event["uelist"][item]["isdn"]);
			}
		}
		event["eventName"] = "OnSubscribeGISResult";
		this.EVENT_LIST["GisNotify"]["OnSubscribeGISResult"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["GisNotify"]["OnSubscribeGISResult"]);
	} else if (opt == "unsub") {
		// 取消订阅

		for (var item = 0; item < event["uelist"].length; item++) {
			if (event["uelist"][item]["rsp"] == "0" && cloudICP.util.includes(cloudICP.dispatch.gis.subList, event[
				"uelist"][item]["isdn"])) {
				var index = cloudICP.dispatch.gis.subList.indexOf(event["uelist"][item]["isdn"]);
				if (index != -1) {
					cloudICP.dispatch.gis.subList.splice(index, 1);
				}
			}
		}

		event["eventName"] = "OnUnSubscribeGISResult";
		this.EVENT_LIST["GisNotify"]["OnUnSubscribeGISResult"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["GisNotify"]["OnUnSubscribeGISResult"]);
	} else if (opt == "report") {
		// 上报通知

		for (var item = 0; item < event["list"].length; item++) {
			if (!cloudICP.util.includes(cloudICP.dispatch.gis.subList, event["list"][item]["isdn"])) {
				event["list"].splice(item, 1);
			}
		}

		if (event["list"].length == 0) {
			return;
		}

		event["eventName"] = "OnRecvGISNotify";
		this.EVENT_LIST["GisNotify"]["OnRecvGISNotify"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["GisNotify"]["OnRecvGISNotify"]);
	} else if (opt == "track") {
		event["eventName"] = "OnRecvGISTrackNotify";
		this.EVENT_LIST["GisNotify"]["OnRecvGISTrackNotify"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["GisNotify"]["OnRecvGISTrackNotify"]);
	} else {
		cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "delGisNotify: unkown opt. the opt is." + opt });
		return;
	}
}

/**
 * 处理三方广播的结果通知
 * @param event
 */
ICPSDK_Dispatch_Event.prototype.delBroadcastInfoNotify = function (event) {
	var opt = event["opt"];
	if (undefined != opt) {
		delete event.opt;
	}

	if (opt == "startCall") {
		// 发起广播
		event["eventName"] = "OnStartCallResult";
		this.EVENT_LIST["BroadcastInfoNotify"]["OnStartCallResult"](event);
	} else if (opt == "endCall") {
		// 停止广播
		event["eventName"] = "OnEndCallResult";
		this.EVENT_LIST["BroadcastInfoNotify"]["OnEndCallResult"](event);
	} else if (opt == "getList") {
		// 查询广播信息
		event["eventName"] = "OnQueryBroadcastInfoListNotify";
		this.EVENT_LIST["BroadcastInfoNotify"]["OnQueryBroadcastInfoListNotify"](event);
	} else {
		cloudICP.util.log(undefined, { "logLevel": "error", "logMsg": "delBroadcastInfoNotify: unkown opt. the opt is." + opt });
		return;
	}
}

/**
 * 处理模块的状态通知
 */
ICPSDK_Dispatch_Event.prototype.delModuleNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var statusType = event["statustype"];
	if (undefined != statusType) {
		delete event.statustype;
	}
	var statusValue = event["statusvalue"];
	if (statusType == "1") {
		//短信
		if (statusValue == "1") {
			//短信溢出
			event["eventName"] = "OnDispSMSModuleNotify";
			this.EVENT_LIST["MsNotify"]["OnDispSMSModuleNotify"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnDispSMSModuleNotify"]);
		} else if (statusValue == "2") {
			//短信连接断开
			var event = {};
			event["eventName"] = "OnDisConnection";
			event["moduleType"] = "1";
			this.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
		} else if (statusValue == "3") {
			//短信连接恢复
			var event = {};
			event["eventName"] = "OnConnection";
			event["moduleType"] = "1";
			this.EVENT_LIST["ModuleNotify"]["OnConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnConnection"]);
		}

	} else if (statusType == "2") {
		//彩信
		event["eventName"] = "OnDispMMSModuleNotify";
		this.EVENT_LIST["MsNotify"]["OnDispMMSModuleNotify"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnDispMMSModuleNotify"]);
	} else if (statusType == "6") {
		//表示SIP模块
		if (statusValue == "15") {
			//用户已经登出
			clearTimeout(cloudICP.dispatch.auth.sendHeartbeatTimeOutId);
			delete event.statusvalue;
			logoutCleanUp();
			event["eventName"] = "OnDispatchKickOutNotifyEvent";
			this.EVENT_LIST["ModuleNotify"]["OnDispatchKickOutNotifyEvent"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnDispatchKickOutNotifyEvent"]);
		} else if (statusValue == "9") {
			//SIP连接断开
			event = {};
			event["eventName"] = "OnDisConnection";
			event["moduleType"] = "2";
			this.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
		} else if (statusValue == "10") {
			//SIP连接恢复
			event = {};
			event["eventName"] = "OnConnection";
			event["moduleType"] = "2";
			this.EVENT_LIST["ModuleNotify"]["OnConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnConnection"]);
		} else if (statusValue == "22") {
			//账号被删除
			delete event.statusvalue;
			logoutCleanUp();
			event["eventName"] = "OnDeleteAccountNotify";
			this.EVENT_LIST["ModuleNotify"]["OnDeleteAccountNotify"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnDeleteAccountNotify"]);
		} else if (statusValue == "17") {
			//密码被修改
			delete event.statusvalue;
			cloudICP.userInfo["isdn"] = "";
			logoutCleanUp();
			event["eventName"] = "OnModifyPasswordNotify";
			event["rsp"] = "0";
			this.EVENT_LIST["ModuleNotify"]["OnModifyPasswordNotify"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnModifyPasswordNotify"]);
		}
	} else if (statusType == "12") {
		if (statusValue == "43") {
			// push连接断开
			event = {};
			event["eventName"] = "OnPushDisConnection";
			event["moduleType"] = "12";
			this.EVENT_LIST["ModuleNotify"]["OnDisConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnDisConnection"]);
		} else if (statusValue == "44") {
			// push连接
			event = {};
			event["eventName"] = "OnPushConnection";
			event["moduleType"] = "12";
			this.EVENT_LIST["ModuleNotify"]["OnConnection"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnConnection"]);
		}
	} else if (statusType == "9") {
		if (event["statusvalue"] == "16") {
			if (event["param"]["type"] == "4") {
				if (event["param"]["ret"] == 0) {
					var retEvent = {
						"eventName": "OnTransferSuccess",
						"rsp": "0"
					}
					this.EVENT_LIST["VoiceNotify"]["OnTransferSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTransferSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnTransferFailure",
						"rsp": event["param"]["ret"]
					}
					this.EVENT_LIST["VoiceNotify"]["OnTransferFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTransferFailure"]);
				}
			} else if (event["param"]["type"] == "5") {
				if (event["param"]["ret"] != "0") {
					var retEvent = {
						"eventName": "OnInterceptFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VoiceNotify"]["OnInterceptFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnInterceptFailure"]);
				} else if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnInterceptSuccess",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VoiceNotify"]["OnInterceptSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnInterceptSuccess"]);
				}
			} else if (event["param"]["type"] == "0") {
				if (event["param"]["ret"] != "0") {
					var retEvent = {
						"eventName": "OnBreakOffFailure",
						"rsp": event["param"]["ret"],
						"value": {
							"objid": event["param"]["ObjId"]
						}
					}
					this.EVENT_LIST["VoiceNotify"]["OnBreakOffFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnBreakOffFailure"]);
				} else if (event["param"]["ret"] == "0") {
					if (cloudICP.dispatch.group.isCurrentPtt["grpid"] == event["param"]["ObjId"]) {
						cloudICP.dispatch.group.isCurrentPtt = {
							"grpid": event["param"]["ObjId"],
							"isPtt": false
						};
					}

					var retEvent = {
						"eventName": "OnBreakOffSuccess",
						"rsp": event["param"]["ret"],
						"value": {
							"objid": event["param"]["ObjId"]
						}
					}
					this.EVENT_LIST["VoiceNotify"]["OnBreakOffSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnBreakOffSuccess"]);

				}
			} else if (event["param"]["type"] == "1") {
				var retEvent = {
					"eventName": "OnTalkingGroupCallJoinNotify",
					"rsp": event["param"]["ret"],
					"value": {
						"grpid": event["param"]["ObjId"]
					}
				}
				this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallJoinNotify"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallJoinNotify"]);
			} else if (event["param"]["type"] == "7") {
				if (event["param"]["ret"] != "0") {
					var retEvent = {
						"eventName": "OnVideoDispatchFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VideoNotify"]["OnVideoDispatchFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnVideoDispatchFailure"]);
				} else {
					var retEvent = {
						"eventName": "OnVideoDispatchSuccess",
						"rsp": "0",
					}
					this.EVENT_LIST["VideoNotify"]["OnVideoDispatchSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnVideoDispatchSuccess"]);
				}
			} else if (event["param"]["type"] == "8") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnCancelVideoDispatchSuccess",
						"rsp": "0",
					}
					this.EVENT_LIST["VideoNotify"]["OnCancelVideoDispatchSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnCancelVideoDispatchSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnCancelVideoDispatchFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VideoNotify"]["OnCancelVideoDispatchFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnCancelVideoDispatchFailure"]);
				}

			} else if (event["param"]["type"] == "9") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnStopVideoUploadWallSuccess",
						"rsp": "0",
						"value": {
							"channel": event["param"]["DstObjId"]
						}
					}
					this.EVENT_LIST["VideoNotify"]["OnStopVideoUploadWallSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnStopVideoUploadWallSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnStopVideoUploadWallFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VideoNotify"]["OnStopVideoUploadWallFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnStopVideoUploadWallFailure"]);
				}
			} else if (event["param"]["type"] == "10") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnStartVideoUploadWallSuccess",
						"rsp": "0",
						"value": {
							"channel": event["param"]["DstObjId"],
							"src": event["param"]["SrcObjId"]
						}
					}
					this.EVENT_LIST["VideoNotify"]["OnStartVideoUploadWallSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnStartVideoUploadWallSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnStartVideoUploadWallFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VideoNotify"]["OnStartVideoUploadWallFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnStartVideoUploadWallFailure"]);
				}
			} else if (event["param"]["type"] == "17") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnAddTalkingGroupTempUserSuccess",
						"groupid": event["param"]["groupid"],
						"useid": event["param"]["useid"],
						"rsp": "0",
					}
					this.EVENT_LIST["GroupCallNotify"]["OnAddTalkingGroupTempUserSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnAddTalkingGroupTempUserSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnAddTalkingGroupTempUserFailure",
						"rsp": event["param"]["ret"],
						"groupid": event["param"]["groupid"],
						"useid": event["param"]["useid"],
					}
					this.EVENT_LIST["GroupCallNotify"]["OnAddTalkingGroupTempUserFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnAddTalkingGroupTempUserFailure"]);
				}
			} else if (event["param"]["type"] == "21") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnCancelTransferSuccess",
						"rsp": "0",
					}
					this.EVENT_LIST["VoiceNotify"]["OnCancelTransferSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCancelTransferSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnCancelTransferFailure",
						"rsp": event["param"]["ret"],
					}
					this.EVENT_LIST["VoiceNotify"]["OnCancelTransferFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCancelTransferFailure"]);
				}
			} else if (event["param"]["type"] == "24") {

				// modified by lwx1179774 问题是保持和取消保持偶尔会失败，策略是加了延时处理
				setTimeout(function () {
					var holdCid = "-1";
					var callStatusMgr = cloudICP.util.callStatusMgr;

					for (var index = callStatusMgr.holdMgr.length - 1; index >= 0; index--) {
						var call = callStatusMgr.allCalls[callStatusMgr.holdMgr[index]];
						var callID = "";
						// 通话记录已随释放被清理时跳过该条目，否则读取字段会抛异常并中断本次处理
						if (!call) {
							continue;
						}
						if (call["callee"] == cloudICP.userInfo["isdn"]) {
							callID = call["caller"];
						} else if (call["caller"] == cloudICP.userInfo["isdn"]) {
							callID = call["callee"];
						} else {
							return;
						}
						if (call && callID == event["param"]["isdn"]) {
							holdCid = callStatusMgr.holdMgr[index];
							callStatusMgr.holdMgr.splice(index, 1);
							break;
						}
					}

					if (holdCid == "-1") {
						return;
					}

					if (event["param"]["ret"] == "0") {
						var retEvent = {
							"eventName": "OnHoldSuccess",
							"rsp": "0",
							"value": {
								"peerid": event["param"]["isdn"],
								"cid": holdCid
							}
						}
						callStatusMgr.updateCallStatus(null, callStatusMgr.HOLD, {
							"value": {
								"cid": holdCid
							}
						});
						cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"].event = retEvent;
						sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"]);
					} else {
						var retEvent = {
							"eventName": "OnHoldFailure",
							"rsp": event["param"]["ret"],
							"value": {
								"peerid": event["param"]["isdn"],
								"cid": holdCid
							}
						}

						cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"].event = retEvent;
						sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnHoldFailure"]);
					}
				}, 500);
			} else if (event["param"]["type"] == "25") {

				// modified by lwx1179774 问题是保持和取消保持偶尔会失败，策略是加了延时处理
				setTimeout(function () {
					var holdCid = "-1";
					var callStatusMgr = cloudICP.util.callStatusMgr;

					for (var index = callStatusMgr.holdMgr.length - 1; index >= 0; index--) {
						var call = callStatusMgr.allCalls[callStatusMgr.holdMgr[index]];
						var callID = "";
						// 通话记录已随释放被清理时跳过该条目，否则读取字段会抛异常并中断本次处理
						if (!call) {
							continue;
						}
						if (call["callee"] == cloudICP.userInfo["isdn"]) {
							callID = call["caller"];
						} else if (call["caller"] == cloudICP.userInfo["isdn"]) {
							callID = call["callee"];
						} else {
							return;
						}
						if (call && callID == event["param"]["isdn"]) {
							holdCid = callStatusMgr.holdMgr[index];
							callStatusMgr.holdMgr.splice(index, 1);
							break;
						}
					}

					if (holdCid == "-1") {
						return;
					}

					if (event["param"]["ret"] == "0") {
						var retEvent = {
							"eventName": "OnUnholdSuccess",
							"rsp": "0",
							"value": {
								"peerid": event["param"]["isdn"],
								"cid": holdCid
							}
						}

						callStatusMgr.unholdCall(holdCid, reqId);

						callStatusMgr.updateCallStatus(null, callStatusMgr.CONNECTING, {
							"value": {
								"cid": holdCid
							}
						});
						cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"].event = retEvent;
						sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"]);
					} else {
						var retEvent = {
							"eventName": "OnUnholdFailure",
							"rsp": event["param"]["ret"],
							"value": {
								"peerid": event["param"]["isdn"],
								"cid": holdCid
							}
						}

						cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnUnholdFailure"].event = retEvent;
						sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["VoiceNotify"]["OnUnholdFailure"]);
					}
				}, 500);
			} else if (event["param"]["type"] == "26") {
                setTimeout(function () {
                    var holdCid = "-1";
                    var callStatusMgr = cloudICP.util.callStatusMgr;

                    for (var index = callStatusMgr.holdMgr.length - 1; index >= 0; index--) {
                        var call = callStatusMgr.allCalls[callStatusMgr.holdMgr[index]];
                        var callID = "";
                        // 通话记录已随释放被清理时跳过该条目，否则读取字段会抛异常并中断本次处理
                        if (!call) {
                            continue;
                        }
                        if (call["callee"] == cloudICP.userInfo["isdn"]) {
                            callID = call["caller"];
                        } else if (call["caller"] == cloudICP.userInfo["isdn"]) {
                            callID = call["callee"];
                        } else {
                            return;
                        }
                        if (call && callID == event["param"]["isdn"]) {
                            holdCid = callStatusMgr.holdMgr[index];
                            callStatusMgr.holdMgr.splice(index, 1);
                            break;
                        }
                    }

                    if (holdCid == "-1") {
                        return;
                    }

                    if (event["param"]["ret"] == "0") {
                        var retEvent = {
                            "eventName": "OnHoldConfSuccess",
                            "rsp": "0",
                            "value": {
                                "confCode": event["param"]["isdn"],
                                "cid": holdCid
                            }
                        }
                        callStatusMgr.updateCallStatus(null, callStatusMgr.HOLD, {
                            "value": {
                                "cid": holdCid
                            }
                        });
                        cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfSuccess"].event = retEvent;
                        sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfSuccess"]);
                    } else {
                        var retEvent = {
                            "eventName": "OnHoldConfFailure",
                            "rsp": event["param"]["ret"],
                            "value": {
                                "confCode": event["param"]["isdn"],
                                "cid": holdCid
                            }
                        }

                        cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfFailure"].event = retEvent;
                        sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnHoldConfFailure"]);
                    }
                },500);
			} else if (event["param"]["type"] == "27") {
                setTimeout(function () {
                    var holdCid = "-1";
                    var callStatusMgr = cloudICP.util.callStatusMgr;

                    for (var index = callStatusMgr.holdMgr.length - 1; index >= 0; index--) {
                        var call = callStatusMgr.allCalls[callStatusMgr.holdMgr[index]];
                        var callID = "";
                        // 通话记录已随释放被清理时跳过该条目，否则读取字段会抛异常并中断本次处理
                        if (!call) {
                            continue;
                        }
                        if (call["callee"] == cloudICP.userInfo["isdn"]) {
                            callID = call["caller"];
                        } else if (call["caller"] == cloudICP.userInfo["isdn"]) {
                            callID = call["callee"];
                        } else {
                            return;
                        }
                        if (call && callID == event["param"]["isdn"]) {
                            holdCid = callStatusMgr.holdMgr[index];
                            callStatusMgr.holdMgr.splice(index, 1);
                            break;
                        }
                    }

                    if (holdCid == "-1") {
                        return;
                    }

                    if (event["param"]["ret"] == "0") {
                        var retEvent = {
                            "eventName": "OnUnholdConfSuccess",
                            "rsp": "0",
                            "value": {
                                "confCode": event["param"]["isdn"],
                                "cid": holdCid
                            }
                        }

                        callStatusMgr.unholdCall(holdCid, reqId);

                        callStatusMgr.updateCallStatus(null, callStatusMgr.CONNECTING, {
                            "value": {
                                "cid": holdCid
                            }
                        });

                        cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnholdConfSuccess"].event = retEvent;
                        sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnholdConfSuccess"]);
                    } else {
                        var retEvent = {
                            "eventName": "OnUnholdConfFailure",
                            "rsp": event["param"]["ret"],
                            "value": {
                                "confCode": event["param"]["isdn"],
                                "cid": holdCid
                            }
                        }

                        cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnholdConfFailure"].event = retEvent;
                        sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnholdConfFailure"]);
                    }
                },500);
			} else if (event["param"]["type"] == "11") {
				if (event["param"]["ret"] != "0") {
					var retEvent = {
						"eventName": "OnDynamicGroupOptFailed",
						"rsp": event["param"]["ret"],
						"grpid": event["param"]["group"],
						"opt": event["param"]["opt"]
					}

					this.EVENT_LIST["GroupNotify"]["OnDynamicGroupOptFailed"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnDynamicGroupOptFailed"]);
				}
			} else if (event["param"]["type"] == "28") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnConfProxyFloorSuccess",
						"rsp": "0",
						"value": {
							"member": event["param"]["member"],
							"operation": event["param"]["operation"]
						}
					}
					this.EVENT_LIST["PhoneConfNotify"]["OnConfProxyFloorSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfProxyFloorSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnConfProxyFloorFailure",
						"rsp": event["param"]["ret"],
						"value": {
							"member": event["param"]["member"],
							"operation": event["param"]["operation"]
						}
					}
					this.EVENT_LIST["PhoneConfNotify"]["OnConfProxyFloorFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfProxyFloorFailure"]);
				}
			} else if (event["param"]["type"] == "29") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnQueryPDTGroupSuccess",
						"rsp": "0",
						"value": {
							"userid": event["param"]["userid"],
							"operation": event["param"]["operation"],
							"groupid": event["param"]["groupid"],
							"result": event["param"]["result"]
						}
					}
					this.EVENT_LIST["GroupCallNotify"]["OnQueryPDTGroupSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnQueryPDTGroupSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnQueryPDTGroupFailure",
						"rsp": event["param"]["ret"],
						"value": {
							"userid": event["param"]["userid"],
							"operation": event["param"]["operation"]
						}
					}
					this.EVENT_LIST["GroupCallNotify"]["OnQueryPDTGroupFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnQueryPDTGroupFailure"]);
				}
			} else if (event["param"]["type"] == "30") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnSetListenGroupSuccess",
						"rsp": "0",
						"value": {
							"operation": event["param"]["operation"],
							"groupid": event["param"]["groupid"],
							"result": event["param"]["result"]
						}
					}
					this.EVENT_LIST["GroupCallNotify"]["OnSetListenGroupSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnSetListenGroupSuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnSetListenGroupFailure",
						"rsp": event["param"]["ret"],
						"value": {
							"groupid": event["param"]["groupid"],
							"operation": event["param"]["operation"]
						}
					}
					this.EVENT_LIST["GroupCallNotify"]["OnSetListenGroupFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnSetListenGroupFailure"]);
				}
			} else if (event["param"]["type"] == "31") {
				if (event["param"]["ret"] == "0") {
					var retEvent = {
						"eventName": "OnSetLinkedPhoneSuccess",
						"rsp": "0"

					}
					this.EVENT_LIST["ModuleNotify"]["OnSetLinkedPhoneSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnSetLinkedPhoneSuccess"]);

				} else {
					var retEvent = {
						"eventName": "OnSetLinkedPhoneFailure",
						"rsp": event["param"]["ret"]
					}
					this.EVENT_LIST["ModuleNotify"]["OnSetLinkedPhoneFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["ModuleNotify"]["OnSetLinkedPhoneFailure"]);
				}
			}
		}
	}
};

ICPSDK_Dispatch_Event.prototype.delMsNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var opt = event["opt"];
	if (undefined != opt) {
		delete event.opt;
	}
	var value = event["value"];
	if (undefined == value) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delMsNotify: value is undefined."
		});
		return;
	}

	var type = value["type"];
	if (undefined != type) {
		delete value.type;
	}

	if (undefined != value["direction"]) {
		delete value.direction;
	}

	if (type == "0001") {
		//短信
		if (undefined != value["statuscode"]) {
			delete value.statuscode;
		}
		if (undefined != value["speed"]) {
			delete value.speed;
		}

		if (undefined != value["attach"]) {
			delete value.attach;
		}

		if (opt == "recvmsg") {
			//接收短信
			event["rsp"] = "0";

			// 转化时区
			if (value["state"] == 1) {
				var tmpTime = value["date"].split("-");
				var tempDate = value["time"].split(":");
				var time = new Date(Date.UTC(tmpTime[0], parseInt(tmpTime[1]) - 1, tmpTime[2], tempDate[0],
					tempDate[1], tempDate[2]));
				var mYear = time.getFullYear().toString();
				var tempMonth = time.getMonth() + 1;
				var mMonth = (tempMonth < 10) ? "0" + tempMonth.toString() : tempMonth.toString();
				var mDay = (time.getDate() < 10) ? "0" + time.getDate().toString() : time.getDate().toString();
				var mHour = (time.getHours() < 10) ? "0" + time.getHours().toString() : time.getHours().toString();
				var mMinute = (time.getMinutes() < 10) ? "0" + time.getMinutes().toString() : time.getMinutes()
					.toString();
				var mSecond = (time.getSeconds() < 10) ? "0" + time.getSeconds().toString() : time.getSeconds()
					.toString();

				value["date"] = mYear + "-" + mMonth + "-" + mDay;
				value["time"] = mHour + ":" + mMinute + ":" + mSecond;
			}

			if (undefined != value["state"]) {
				delete value.state;
			}

			event["eventName"] = "OnRecvDispSMSNotify";
			if (undefined != event["value"]["audiocontent"]) {
				event["value"]["audiocontent"] = event["value"]["audiocontent"].replace(/-/g, "+");
				event["value"]["audiocontent"] = event["value"]["audiocontent"].replace(/_/g, "/");
			}
			this.EVENT_LIST["MsNotify"]["OnRecvDispSMSNotify"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnRecvDispSMSNotify"]);
		} else if (opt == "sendresult") {
			//发送短信
			if (undefined != value["groupid"]) {
				delete value.groupid;
			}

			if (undefined != value["state"]) {
				delete value.state;
			}

			if (undefined != value["emerg_groupid"]) {
				delete value.emerg_groupid;
			}
			if (undefined != value["emerg_ueid"]) {
				delete value.emerg_ueid;
			}

			// value.msgid = new Date(value["date"] + " " + value["time"]).getTime().toString()
			event["eventName"] = "OnSendDispSMSResult";
			this.EVENT_LIST["MsNotify"]["OnSendDispSMSResult"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnSendDispSMSResult"]);
		}
	} else if (type == "0002") {
		//状态短信
		if (undefined != value["state"]) {
			delete value.state;
		}
		if (undefined != event["rsp"]) {
			delete event.rsp;
		}
		if (undefined != value["speed"]) {
			delete value.speed;
		}
		if (undefined != value["emerg_groupid"]) {
			delete value.emerg_groupid;
		}
		if (undefined != value["emerg_ueid"]) {
			delete value.emerg_ueid;
		}
		if (undefined != value["groupid"]) {
			delete value.groupid;
		}
		if (undefined != value["attach"]) {
			delete value.attach;
		}
		event["eventName"] = "OnRecvStateMsgNotify";
		this.EVENT_LIST["MsNotify"]["OnRecvStateMsgNotify"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnRecvStateMsgNotify"]);
	} else if (type == "0003") {
		//表示告警信息

	} else if (type == "0004") {
		if (undefined != value["speed"]) {
			delete value.speed;
		}

		if (undefined != value["statuscode"]) {
			delete value.statuscode;
		}

		//表示彩信
		if (opt == "recvmsg") {
			//接收彩信
			event["rsp"] = "0";

			// 转化时区
			if (value["state"] == 1) {
				var tmpTime = value["date"].split("-");
				var tempDate = value["time"].split(":");
				var time = new Date(Date.UTC(tmpTime[0], parseInt(tmpTime[1]) - 1, tmpTime[2], tempDate[0],
					tempDate[1], tempDate[2]));
				var mYear = time.getFullYear().toString();
				var tempMonth = time.getMonth() + 1;
				var mMonth = (tempMonth < 10) ? "0" + tempMonth.toString() : tempMonth.toString();
				var mDay = (time.getDate() < 10) ? "0" + time.getDate().toString() : time.getDate().toString();
				var mHour = (time.getHours() < 10) ? "0" + time.getHours().toString() : time.getHours().toString();
				var mMinute = (time.getMinutes() < 10) ? "0" + time.getMinutes().toString() : time.getMinutes()
					.toString();
				var mSecond = (time.getSeconds() < 10) ? "0" + time.getSeconds().toString() : time.getSeconds()
					.toString();

				value["date"] = mYear + "-" + mMonth + "-" + mDay;
				value["time"] = mHour + ":" + mMinute + ":" + mSecond;
			}

			if (undefined != value["state"]) {
				delete value.state;
			}

			event["eventName"] = "OnRecvDispMMSNotify";
			this.EVENT_LIST["MsNotify"]["OnRecvDispMMSNotify"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnRecvDispMMSNotify"]);
		} else if (opt == "sendresult") {
			//发送彩信
			if (undefined != value["groupid"]) {
				delete value.groupid;
			}

			if (undefined != value["state"]) {
				delete value.state;
			}

			if (undefined != value["emerg_groupid"]) {
				delete value.emerg_groupid;
			}
			if (undefined != value["emerg_ueid"]) {
				delete value.emerg_ueid;
			}

			event["eventName"] = "OnSendDispMMSResult";
			this.EVENT_LIST["MsNotify"]["OnSendDispMMSResult"].event = event;
			sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnSendDispMMSResult"]);
		}

	} else if (type == "0010") {
		//表示ACK消息（短彩信回执通知，value含msgid/ACKState(receive|read)）
		event["eventName"] = "OnSMSAck";
		this.EVENT_LIST["MsNotify"]["OnSMSAck"].event = event;
		sendEvent2Page(reqId, this.EVENT_LIST["MsNotify"]["OnSMSAck"]);

	} else if (type == "0011") {
		//表示消息发送失败错误码
	}


}

/**
 * 处理视频通知
 */
ICPSDK_Dispatch_Event.prototype.delVideoNotify = async function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var tabPageId = reqId;
	var rsp = event["rsp"];
	if (undefined == rsp) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delVideoNotify: rsp is undefined."
		});
		return;
	}

	var value = event["value"];
	if (undefined == value) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delVideoNotify: value is undefined."
		});
		return;
	}

	// ===== [新增] 提取 E2EE 加密信息 =====
	var videoCallId = value["cid"] || "0";
	var videoEncryptType = value["encryptType"] || "";
	var videoMikey = value["mikey"] || "";
	// [新增] 记录本事件原始是否携带加密参数（在下方"回落读取"覆盖之前）。
	// 主叫接通(3003)以事件本身是否带 encryptType/mikey 判断对端是否支持 E2EE：
	//   事件带加密 → 对端支持 → 不回落；
	//   事件不带加密 → 对端不支持 → 需回落降级为非加密。
	// 不能用回落读取后的值判断，否则会把主叫 dial 时自存到 allCalls 的加密信息误当作对端支持，导致永不回落。
	var videoEventHasEncrypt = (videoEncryptType === "E2EE" && videoMikey !== "");
	// 回落：若本事件未携带加密信息，则从已保存的呼叫会话读取
	// （被叫入呼场景：mikey 来自 INVITE SDP，在入呼通知时 saveCallEncryptInfo('in') 落库）
	if (!videoEncryptType || !videoMikey) {
		var savedVidEncCall = cloudICP.util.callStatusMgr.allCalls[videoCallId];
		if (savedVidEncCall) {
			if (!videoEncryptType) videoEncryptType = savedVidEncCall.encryptType || "";
			if (!videoMikey) videoMikey = savedVidEncCall.mikey || "";
		}
	}
	var videoIsEncrypt = (videoEncryptType === "E2EE" && videoMikey !== "");

	if (videoIsEncrypt) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": "delVideoNotify: encryptType=E2EE, cid=" + videoCallId
		});
	}
	// ===== E2EE 加密信息提取结束 =====

	var confInfo = value["confInfo"];
	if (undefined != confInfo) {
		if (!!confInfo["confInternalId"]) {
			value["confId"] = confInfo["confInternalId"];
		}
		delete value.confInfo;
	}

	var from;
	if (undefined != value["from"] && value["from"] != "" && value["caller"] != value["from"]) {
		from = value["from"];
	} else {
		from = value["caller"];
	}

	var newEvent = {
		"eventName": "",
		"rsp": rsp,
		"value": {
			"callee": value["callee"],
			"caller": value["caller"],
			"cid": value["cid"],
			"fmt": value["fmt"]
		}
	}
    newEvent.extendParam = {};

	if (value["caller"] == cloudICP.userInfo["isdn"]) {
		// 呼出方
		switch (rsp) {
			case "3004": // recv 100 trying
				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (!!callStatusMgr.windowInfos[value["callee"]]) { //视频点呼、视频监控、主动入会
					callStatusMgr.windowInfos[value["callee"]]["cid"] = event["value"]["cid"];
				}
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.NEW, event, confInfo);
					break;
				}

				if (event["value"]["isVideoDial"] == "0") {
					cloudICP.util.callStatusMgr.windowInfos[value["callee"]] = cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
					var callStatusMgr = cloudICP.util.callStatusMgr;
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.NEW, event);

					newEvent["value"]["calltype"] = "monitor";
					newEvent["eventName"] = "OnDialOutProceeding";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"]);
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.NEW, event);

				newEvent["value"]["calltype"] = "video";
				newEvent["eventName"] = "OnDialOutProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"]);
				break;
			// 视频振铃事件
			case "3005": // recv 180 ringing
				// 播放回铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 播放回铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: 'ringback' })
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					if (!isEventMultiSubscribed("OnDialOutRinging")) {
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: 'ringback' }});
					}
				} else {
					var param =
						"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":1, \"delay\":0, \"duration\":0, \"playcount\":0}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RINGING, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfDialOutRinging";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfDialOutRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfDialOutRinging"]);
					break;
				} else if (call && call.callType == callStatusMgr.MONITOR) {
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.RINGING, event);

					newEvent["value"]["calltype"] = "monitor";
					newEvent["eventName"] = "OnDialOutRinging";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"]);
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RINGING, event);

				newEvent["value"]["calltype"] = "video";
				newEvent["eventName"] = "OnDialOutRinging";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"]);
				break;
			// 视频点呼建立事件
			case "3003":
				// 保存加密信息到呼叫会话
				cloudICP.util.callStatusMgr.saveCallEncryptInfo(videoCallId, cloudICP.util.callStatusMgr.VIDEO, videoEncryptType, videoMikey, value["caller"], value["callee"], 'out');

				// ===== [新增] 加密回落检测 =====
				// 以 3003 事件本身是否携带加密参数为准：事件未带加密即对端不支持 E2EE，需回落降级。
				// （原逻辑用回落读取后的 videoIsEncrypt/videoEncryptType 判断，会把主叫自存的加密信息误当作对端支持，导致永不回落。）
				if (!videoEventHasEncrypt) {
					var vidEncCallSession = cloudICP.util.callStatusMgr.allCalls[videoCallId];
					if (vidEncCallSession && vidEncCallSession.encryptType === "E2EE") {
						cloudICP.util.log(tabPageId, {
							"logLevel": "warn",
							"logMsg": "delVideoNotify: 加密回落 - 被叫不支持加密，降级为非加密通话, cid=" + videoCallId
						});
						vidEncCallSession.encryptType = "";
						vidEncCallSession.mikey = null;
						// 同步清除本次事件的加密标识，确保后续建媒体通道不注入加密参数（encType/kmcSessionId）
						videoEncryptType = "";
						videoMikey = "";
						videoIsEncrypt = false;

						// 释放主叫端已创建的 KMC 会话（createSession 成功但 getMikey/信令不支持加密）；仅加密业务需清理
						if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
							var vidfallbackKmcSid = cloudICP["_currentKmcSessionId"];
							cloudICP.kmcClient.releaseSession(vidfallbackKmcSid).catch(function() {});
							cloudICP["_currentKmcSessionId"] = null;
						}
					}
				}
				// ===== 加密回落检测结束 =====
				var ackReplyParam;
				if (value["local_video"] != "0.0.0.0,0" && value["server_video"] != "0.0.0.0,0") {
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]] = event;
					// 免插件支持ackflag回复
					if (-1 !== cloudICP.config["mode"].indexOf("explore") && event["ackflag"] == "true") {	
						cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "get ack flag from sdkserver(cid=" + value["cid"] + ")." });
						ackReplyParam = {
							"url": cloudICP.getSdkServerUrl() + "/v1/video/" + cloudICP.userInfo["isdn"] + "/sendack/" + value["cid"],
							"type": "POST",
							"data": {
								"opt": "sendack",
								"cid": value["cid"],
								"reqId": reqId
							},
							"callback": function (data) {
								cloudICP.util.log(undefined, {
									"logLevel": "info",
									"logMsg": "sendack [" + value["cid"] + "] window rsp: " + JSON.stringify(data)
								});
							}
						};
						value["ackReplyParam"] = ackReplyParam;
						
						var ajaxCfg = {
							"type": "POST",
							"url": ackReplyParam.url,
							"data": ackReplyParam.data,
							"callback": function (data) {
								if (data["rsp"] == "1") {
									data["rsp"] = "0";
								}
								ackReplyParam["callback"](data);
							}
						}			
						cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["ackSendFlag"] = false;
						setTimeout(() => {
							if (cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]] && false == cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["ackSendFlag"]) {
								cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["ackSendFlag"] = true;
								cloudICP.util.ajax(ajaxCfg);
								cloudICP.util.log(undefined, { "logLevel": "warn", "logMsg": "timeout, send ack flag to sdkserver(cid=" + value["cid"] + ")." });
							}
						}, 3000);
					}
				}

				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 停止振铃声
					cloudICP.noplugin.closeRingtone(event["value"]["cid"]);

					var callStatusMgr = cloudICP.util.callStatusMgr;
					var call = callStatusMgr.allCalls[event["value"]["cid"]];
                    var callestr;
                    if (confInfo !== undefined) {
                        callestr = confInfo["unifiedAccessCode"];
                        if (callestr === undefined){
                            callestr = value["callee"];
                        }
                    } else {
                        callestr = value["callee"];
                    }
					const windowInfos = callStatusMgr.windowInfos[callestr];
					var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[callestr]; //视频点呼、视频监控、主动入会
					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let VideoCapture = null;
						let MspPlayer = null;
						// let videoDomObj = {};
						let captureContainerID = null;
						let playerContainerID = windowInfos["playerContainerID"];
						// 确定本端和对端的窗口的大小
						const { width, height } = cloudICP.noplugin.getFmt(value["fmt"]);

						// 视频点呼
						if (call && (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.VIDEOCONF)) {
							await cloudICP.dispatch.noplugin.getDeciveDetail();//每次音视频业务都重新获取一次录音、摄像头、扬声器设备
							// 创建容器
							captureContainerID = cloudICP.noplugin.createDom(playerContainerID);
							// captureContainerID = windowInfos["captureContainerID"];
							console.log("创建播放器时间戳", Date.now())
							VideoCapture = new window.VideoCapture({
								// 设置语言为中文
								lang: 'zh',
            					showToast:false,
								// 设置数据格式（可选 YUV 或 H264），浏览器不支持 WebCodecs 时自动回退 YUV 软编码
								dataFormat: cloudICP.dispatch.noplugin.getUploadEncodeFormat(),
								audioOutputFormat: Number(value["audio"]),
								ssrcVideo: value["video_ssrc"],
								ssrcAudio: value["audio_ssrc"],
								debugH264AndPcm: {
									debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
									containerBox: null,
									downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
									rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
								},
								// 处理错误
								onError: (message, error) => {
									console.error('采集错误:', message, error);
								},
								// 处理成功
								onSuccess: message => {
									console.log('操作成功:', message);
									if (sessionStorage.getItem('isLog')) {
										VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
										VideoCapture.setWasmLog(103, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
									}
								},
								// 处理媒体数据
								onData: videoData => {
									// console.log('收到视频数据2:', videoData, Date.now());
									//   判断连接是否建立，建立的话发送rtp
									if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
										_mediaWssMap.get(value["cid"])["connect"].send(videoData);
									}
								},
								previewElement: captureContainerID,
                                videoConfLocalWindow: call.callType == callStatusMgr.VIDEOCONF ? cloudICP.config["videoConfLocalWindow"] : true,
								preview: true,
								renderConverterYUV: false,
								microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
								// renderConverterYUVBox: videoContainer,
							});
							// 静默生产端门控：通道可发送才编码静默音/帧（真实音视频编码路径不受影响）
							bindCaptureSendGate(VideoCapture, value["cid"]);
							// 初始化并开始采集
							const { width, height } = cloudICP.noplugin.getFmt(value["fmt"]);
							await VideoCapture.init({
								video: cloudICP.dispatch.device.videoDevices.length > 0,
								// 业务需要视频：无摄像头时由静默帧保活
								silentVideo: true,
								audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
									sampleRate: 8000,
									channels: 1
								} : false),
								videoConstraints: {
									width: width > cloudICP.dispatch.device.width ? cloudICP.dispatch.device.width : width,
									height: height > cloudICP.dispatch.device.height ? (cloudICP.dispatch.device.width * 9) / 16 : height,
									frameRate: { ideal: cloudICP.dispatch.device.frameRate || 25 }
								},
								facingMode: 'user' // 使用前置摄像头
							});

							VideoCapture.start();
						}
						mspPlayConfig.containerBox = playerContainerID;
						mspPlayConfig.canvasWidth = width;
						mspPlayConfig.canvasHeight = height;
						mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
						mspPlayConfig.rtpConfig = { cid: value["cid"] };
						mspPlayConfig.videoFormat = value["videopttype"] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
						mspPlayConfig.videoPtType = parseInt(value["videopttype"]);
                        mspPlayConfig.videoResizeMode = parseInt(value["videoResizeMode"]);
                        mspPlayConfig.demo_wssflow_enable = cloudICP.config["demo_wssflow_enable"];
						mspPlayConfig.playerDebug = {
							isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
						};
						mspPlayConfig.playerConfig = {
							audioConfig: {
								inputCodec: 'Int16',
								channels: 1,
								sampleRate: 8000,
								flushTime: 20,
								audioVolume: 0.5,
								deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
							},
							playConfig: {
								decodeType: resolveDecodeType(cloudICP.config.decodeType),
								systemType : cloudICP.config.systemType,
							},
							mediaMode: {
								video: true,
								audio: true
							}
						};
						await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig); // 浏览器不支持 webcodecs 时回退 wasm 解码
						MspPlayer = new window.MspPlayer(mspPlayConfig);
						delete mspPlayConfig.containerBox;
						mspPlayConfig.decodeMode = MspPlayer.decodeMode;
						mspPlayConfig.useWebcodecs = MspPlayer.useWebcodecs;
						const wssObj = {
							"cid": value["cid"],
							"connect": _mediaSDKServerWs,
							"player": MspPlayer,
							"capture": VideoCapture,
							"type": "audioAndVideo",
						};
						_mediaWssMap.set(value["cid"], wssObj);
						return MspPlayer;
					}

					cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audioAndVideo", hanndleData);

					if (call && call.callType == callStatusMgr.MONITOR) {
						newEvent["value"]["calltype"] = "monitor";
						newEvent["value"]["src"] = "";
						newEvent["value"]["direction"] = value["direction"];
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
						newEvent["value"]["calltype"] = "dispatch";
						newEvent["value"]["src"] = value["uri"];
						newEvent["value"]["direction"] = "in";
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
						newEvent["value"]["confId"] = call["confId"];
						newEvent["value"]["isVideo"] = "true";
						newEvent["value"]["fmt"] = value["fmt"];
						newEvent["eventName"] = "OnConfConnect";
						this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);		
						
						if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
							let logContent = "PhoneConfNotify "  + "OnConfConnect " + JSON.stringify(newEvent);
							cloudICP.util.serverLogger("info", logContent);
						}
						
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "sub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnSubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
		
								} else {
									cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					} else {
						newEvent["value"]["calltype"] = "video";
						newEvent["eventName"] = "OnCallConnect";
						// 上报事件中携带 encryptType 加密类型参数（不加密时为空字符串）
						newEvent["value"]["encryptType"] = videoEncryptType;
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					// 停止振铃声
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					
					var callStatusMgr = {};
					callStatusMgr.VIDEO = cloudICP.util.callStatusMgr.VIDEO;
					callStatusMgr.VIDEOCONF = cloudICP.util.callStatusMgr.VIDEOCONF;
					var call = cloudICP.util.callStatusMgr.allCalls[event["value"]["cid"]];

                    var callestr;
                    if (confInfo !== undefined) {
                        callestr = confInfo["unifiedAccessCode"];
                        if (callestr === undefined){
                            callestr = value["callee"];
                        }
                    } else {
                        callestr = value["callee"];
                    }

					var windowInfos = cloudICP.util.callStatusMgr.windowInfos[callestr];
					var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[callestr]; //视频点呼、视频监控、主动入会
					
					// 建立音视频连接
					value.rsp = 3003;
					value.websocketType = "audioAndVideo";
					value.callStatusMgr = callStatusMgr;
					value.call = call;
					value.windowInfos = windowInfos;
					value.windowToolbarInfo = windowToolbarInfo;
					console.log('[worker_request] funcId:', FUNCID_ENUM.STARTMEDIA);
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});

					if (call && call.callType == cloudICP.util.callStatusMgr.MONITOR) {
						newEvent["value"]["calltype"] = "monitor";
						newEvent["value"]["src"] = "";
						newEvent["value"]["direction"] = value["direction"];
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == cloudICP.util.callStatusMgr.VIDEODISPATCH) {
						newEvent["value"]["calltype"] = "dispatch";
						newEvent["value"]["src"] = value["uri"];
						newEvent["value"]["direction"] = "in";
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == cloudICP.util.callStatusMgr.VIDEOCONF) {
						newEvent["value"]["confId"] = call["confId"];
						newEvent["value"]["isVideo"] = "true";
						newEvent["value"]["fmt"] = value["fmt"];
						newEvent["eventName"] = "OnConfConnect";
						this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);		
						
						if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
							let logContent = "PhoneConfNotify "  + "PhoneConfNotify " + JSON.stringify(newEvent);
							cloudICP.util.serverLogger("info", logContent);
						}
						
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "sub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnSubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
		
								} else {
									cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					} else {
						newEvent["value"]["calltype"] = "video";
						newEvent["eventName"] = "OnCallConnect";
						// 上报事件中携带 encryptType 加密类型参数（不加密时为空字符串）
						newEvent["value"]["encryptType"] = videoEncryptType;
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					}
				} else {
					// 停止振铃
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
					if (-1 == cloudICP.config["mode"].indexOf("explore")) {
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}

				}

				// 建立音频媒体通道
				if (value["local_audio"] != "0.0.0.0,0" && value["server_audio"] != "0.0.0.0,0") {
					let localArr = value["local_audio"].split(",");
					let serverArr = value["server_audio"].split(",");

					var user = cloudICP.userInfo["isdn"];
					var peerUser = value["callee"];
					if (user == peerUser) {
						peerUser = value["caller"];
					}

					var callStatusMgr = cloudICP.util.callStatusMgr;
					var call = callStatusMgr.allCalls[event["value"]["cid"]];
					if (call && call.callType == callStatusMgr.VIDEOCONF) {
						var param =
							"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"number\": \"conference\",\"user\":\"{7}\", \"peerUser\":\"{8}\"}}, \"reqId\": \"{9}\"}"
								.format(
									parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0],
									serverArr[1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), user,
									peerUser, reqId
								)

						if (-1 == cloudICP.config["mode"].indexOf("explore")) {
							cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
						}
					} else {
						var callNumber;
						if (event["value"]["callee"] != cloudICP.userInfo["isdn"]) {
							callNumber = event["value"]["callee"]
						} else {
							callNumber = event["value"]["caller"];
						}


						if (call && call.callType == callStatusMgr.MONITOR) {
							var param =
								"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"number\": \"{7}\" , \"recvOnly\": true ,\"user\":\"{8}\", \"peerUser\":\"{9}\"}}, \"reqId\": \"{10}\"}"
									.format(
										parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0],
										serverArr[1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(
											callNumber), user, peerUser, reqId
									)

							if (-1 == cloudICP.config["mode"].indexOf("explore")) {
								cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
							}
						} else {
							var param =
								"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"number\": \"{7}\",\"user\":\"{8}\", \"peerUser\":\"{9}\"} }, \"reqId\": \"{10}\"}"
									.format(
										parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0],
										serverArr[1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(
											callNumber), user, peerUser, reqId
									)

						// 注入 KMC 会话参数到音频媒体通道（仅 E2EE 加密视频点呼，与视频通道一致，使语音也走端到端加密）
						// C++ msp_service_media.cpp 从 param["mediaInfo"] 读取，且只有 encType==2(FROMKMC) 才读取 kmcSessionId
						// [新增] videoIsEncrypt 门控：仅本次呼叫确为 E2EE 时才注入；若 3003 未携带加密已回落(videoIsEncrypt=false)，
						// 则不注入，避免把残留的旧 _currentKmcSessionId 误注入到一通非加密呼叫。
						if (videoIsEncrypt && call && call.callType == callStatusMgr.VIDEO && cloudICP.kmcClient && cloudICP.kmcClient.kmcInited) {
							var kmcSid = cloudICP["_currentKmcSessionId"];
							if (kmcSid !== null && kmcSid !== undefined) {
								try {
									var paramObj = JSON.parse(param);
									if (!paramObj.param.mediaInfo) paramObj.param.mediaInfo = {};
									paramObj.param.mediaInfo.isEncrypt = true;
									paramObj.param.mediaInfo.encType = 2; // ENCRYPTION_GETKEY_FROMKMC
									paramObj.param.mediaInfo.kmcSessionId = kmcSid;
									param = JSON.stringify(paramObj);
								} catch (e) {}
							}
						}

						if (-1 == cloudICP.config["mode"].indexOf("explore")) {
								cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
							}
						}
					}
				

				}
				var recvOnly = false;
				if (event["value"]["camera"] == "1") {
					recvOnly = true;
				}

				// 建立视频媒体通道
				if (value["local_video"] != "0.0.0.0,0" && value["server_video"] != "0.0.0.0,0") {
                    var callestr;
                    if (confInfo !== undefined) {
                        callestr = confInfo["unifiedAccessCode"];
                        if (callestr === undefined){
                            callestr = value["callee"];
                        }
                    } else {
                        callestr = value["callee"];
                    }
                    
					var windowInfo;
                    windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
                    if (typeof windowInfo === undefined){
                        windowInfo = cloudICP.util.callStatusMgr.windowInfos[callestr];
                    }
					var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[callestr]; //视频点呼、视频监控、主动入会
					var iuserWindowId = 0;
					var ishowToolbar = 1;
					var ibuttonIDs = 0;
					var bHide = false;
					var bEnableDrag = true;
					var iWidth = 640;
					var iHeight = 480;
					var iPosX = 400;
					var iPosY = 400;
					var fmtType = "TIN";
					var windowMode = cloudICP.config["mode"];
					var videoConfLocalWindow = null;
					var videoResizeMode = cloudICP.config["videoResizeMode"];

					if ((undefined != value["confId"]) && (undefined != cloudICP.config[
						"videoConfLocalWindow"])) { //会议业务
						videoConfLocalWindow = cloudICP.config["videoConfLocalWindow"];
					}
					if (!!windowToolbarInfo) {
						if (undefined != windowToolbarInfo["userWindowId"]) {
							iuserWindowId = parseInt(windowToolbarInfo["userWindowId"]);
							cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["userWindowId"] =
								iuserWindowId;
						}
						if (undefined != windowToolbarInfo["showToolbar"]) {
							ishowToolbar = parseInt(windowToolbarInfo["showToolbar"]);
						}
						if (undefined != windowToolbarInfo["buttonIDs"]) {
							ibuttonIDs = parseInt(windowToolbarInfo["buttonIDs"]);
						}
						if (undefined != windowToolbarInfo["hide"]) {
							bHide = Boolean(windowToolbarInfo["hide"]);
						}
						if (undefined != windowToolbarInfo["enableDrag"]) {
							bEnableDrag = Boolean(windowToolbarInfo["enableDrag"]);
						}
						if (undefined != windowToolbarInfo["mode"]) {
							windowMode = windowToolbarInfo["mode"].toString();
						}
						if (undefined != windowToolbarInfo["fmtType"]) {
							fmtType = windowToolbarInfo["fmtType"].toString();
						}
						if (undefined != windowToolbarInfo["width"]) {
							iWidth = parseInt(windowToolbarInfo["width"]);
						}
						if (undefined != windowToolbarInfo["height"]) {
							iHeight = parseInt(windowToolbarInfo["height"]);
						}
						if (undefined != windowToolbarInfo["posX"]) {
							iPosX = parseInt(windowToolbarInfo["posX"]);
						}
						if (undefined != windowToolbarInfo["posY"]) {
							iPosY = parseInt(windowToolbarInfo["posY"]);
						}
						if (undefined != windowToolbarInfo["videoConfLocalWindow"]) {
							videoConfLocalWindow = windowToolbarInfo["videoConfLocalWindow"];
						}
						if (undefined != windowToolbarInfo["videoResizeMode"]) {
							videoResizeMode = windowToolbarInfo["videoResizeMode"];
						}
					}
					if ((!!windowInfo) && (!!windowInfo["iCid"])) {
						if (undefined != windowInfo["userWindowId"]) {
							iuserWindowId = parseInt(windowInfo["userWindowId"]);
							cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["userWindowId"] =
								iuserWindowId;
						}
						if (undefined != windowInfo["showToolbar"]) {
							ishowToolbar = parseInt(windowInfo["showToolbar"]);
						}
						if (undefined != windowInfo["buttonIDs"]) {
							ibuttonIDs = parseInt(windowInfo["buttonIDs"]);
						}
						if (undefined != windowInfo["mode"]) {
							windowMode = windowInfo["mode"].toString();
						}
						if (undefined != windowInfo["fmtType"]) {
							fmtType = windowInfo["fmtType"].toString();
						}
						if (undefined != windowInfo["width"]) {
							iWidth = parseInt(windowInfo["width"]);
						}
						if (undefined != windowInfo["height"]) {
							iHeight = parseInt(windowInfo["height"]);
						}
						if (undefined != windowInfo["posX"]) {
							iPosX = parseInt(windowInfo["posX"]);
						}
						if (undefined != windowInfo["posY"]) {
							iPosY = parseInt(windowInfo["posY"]);
						}
						if (undefined != windowInfo["hide"]) {
							bHide = Boolean(windowInfo["hide"]);
						}
						if (undefined != windowInfo["enableDrag"]) {
							bEnableDrag = Boolean(windowInfo["enableDrag"]);
						}
						if (undefined != windowInfo["videoConfLocalWindow"]) {
							videoConfLocalWindow = windowInfo["videoConfLocalWindow"];
						}
						if (undefined != windowInfo["videoResizeMode"]) {
							videoResizeMode = windowInfo["videoResizeMode"];
						}
					}

					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["hide"] = bHide;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["enableDrag"] = bEnableDrag;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["showToolbar"] = ishowToolbar;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["buttonIDs"] = ibuttonIDs;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["width"] = iWidth;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["height"] = iHeight;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["posX"] = iPosX;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["posY"] = iPosY;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["winMode"] = windowMode;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["fmtType"] = fmtType;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["direction"] = "out";
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["rsp"] = event["rsp"];
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["videoConfLocalWindow"] = videoConfLocalWindow;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["tabPageId"] = reqId;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["videoResizeMode"] = videoResizeMode;

					if (0 != iuserWindowId) {
						param =
							"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"userWindowId\": {13}, \"videoResizeMode\": {15} }, \"reqId\": \"{14}\" }"
								.format(
									parseInt(value["cid"]), parseInt(value["cid"]), windowMode, iWidth, iHeight, iPosX,
									iPosY, bHide, bEnableDrag, 0, 0, ishowToolbar, ibuttonIDs, iuserWindowId, reqId, videoResizeMode
								);
					} else {
						param =
							"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"videoResizeMode\": {14} }, \"reqId\": \"{13}\"}"
								.format(
									parseInt(value["cid"]), parseInt(value["cid"]), windowMode, iWidth, iHeight, iPosX,
									iPosY, bHide, bEnableDrag, 0, 0, ishowToolbar, ibuttonIDs, reqId, videoResizeMode
								);
					}
					if (-1 == cloudICP.config["mode"].indexOf("explore")) {
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true); //modify_by_caohui
					}
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[value["cid"]];
				if (call) call.tabPageId = reqId;
				if (call && call.callType == callStatusMgr.MONITOR) {
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.CONNECTING, event);
					break; //暂时不通知上层，等创建窗口成功后通知
				} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.CONNECTING, event);
					callStatusMgr.holdCall(value["cid"], reqId);
					break; //暂时不通知上层，等创建窗口成功后通知
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.CONNECTING, event);
				callStatusMgr.holdCall(event["value"]["cid"], reqId);
				//暂时不通知上层，等创建窗口成功后通知
				//newEvent["value"]["calltype"] = "video";
				//newEvent["value"]["src"] = "";
				//newEvent["value"]["direction"] = "out";
				//newEvent["value"]["ptz"] = event["value"]["ptz"];
				//newEvent["value"]["mute"] = event["value"]["mute"];
				//newEvent["eventName"] = "OnCallConnect";
				//this.EVENT_LIST["VoiceNotify"]["OnCallConnect"](newEvent);
				break;
			case "3008":
				var videoMediaInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				var delay = 0;
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					delay = 0;
				} else if (undefined === videoMediaInfo || undefined === videoMediaInfo["isCreateWindowComplete"] || videoMediaInfo["isCreateWindowComplete"] != true) {
					delay = 5000;
				}
				// 对端挂起事件
				// 停止振铃
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value:value["cid"]});
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}
				
				var vidoReleaseTag = false;
				if (undefined != videoMediaInfo && undefined != videoMediaInfo["value"]
					&& undefined != videoMediaInfo["value"]["releaseTag"]) {
					vidoReleaseTag = videoMediaInfo["value"]["releaseTag"];
				}

				// 删除视频媒体通道
				var bIsNeedDestroyWindow = false;
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
				var videoMediaWorkingInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				var iuserWindowId = 0;
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (undefined != windowToolbarInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["callee"]];
				}
				if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]]) {
					delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
				}
				if (undefined != videoMediaWorkingInfo) { //该视频窗口有业务正在使用
					if (undefined != videoMediaWorkingInfo["value"]["userWindowId"]) {
						iuserWindowId = videoMediaWorkingInfo["value"]["userWindowId"];
					}
					if (undefined != videoMediaWorkingInfo["value"]["isNeedDestroyWindow"] && true ==
						videoMediaWorkingInfo["value"]["isNeedDestroyWindow"]) { //用户需要释放该视频窗口
						bIsNeedDestroyWindow = true;
						delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[iuserWindowId.toString()];
					}
					delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				}
				if (undefined != videoMediaWorkingInfo["value"]["isNeedDestroyWindow"] && true ==
					videoMediaWorkingInfo["value"]["isNeedDestroyWindow"]) { //用户需要释放该视频窗口
					bIsNeedDestroyWindow = true;
					delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[iuserWindowId.toString()];
				}
				delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				
				if (true == bIsNeedDestroyWindow) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"isNeedDestroyWindow\":{1}, \"userWindowId\":{2}}}"
						.format(
							parseInt(value["cid"]), bIsNeedDestroyWindow, iuserWindowId
						);
				} else if (0 != iuserWindowId) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"userWindowId\":{1}}}"
						.format(
							parseInt(value["cid"]), iuserWindowId
						);
				} else {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}}"
						.format(
							parseInt(value["cid"])
						);
				}
				cloudICP.util.CleanThisRepeatsMonitor(value["caller"], value["callee"]);

				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				// 删除内嵌窗口cid
				cloudICP.util.deleteWssflowModeCid(value["cid"]);
				cloudICP.util.callStatusMgr.delWssflowDemoMap(value["cid"]);
				
				if (vidoReleaseTag) { // 创建流已经释放场景不需要重复通知释放消息
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.MONITOR) {
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.RELEASE, event);


					newEvent["value"]["calltype"] = "monitor";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					return;
				} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function() {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
								"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}

						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}

						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function(data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}

									cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"][
										"OnUnsubscribeConfFailure"
									].event = newEvent;
									sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					return;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, event);

				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["releasetype"] = "other";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "out";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "3009":
				// DC挂断事件
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], true));
                    newEvent.extendParam.useDefaultPageId = true;
				}
				var tmpVideoMediaInfo;
				if (undefined != cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]) {
					tmpVideoMediaInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				}
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);

				// 释放 KMC 加密会话（仅加密业务需清理）
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {
						// 释放失败仅记录日志，不影响挂断流程
					});
					cloudICP["_currentKmcSessionId"] = null;
				}

				// 对端挂起事件
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value:value["cid"]});
				} else {
					//停止振铃
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}
				var vidoReleaseTag = false;
				if (undefined != tmpVideoMediaInfo && undefined != tmpVideoMediaInfo["value"]
					&& undefined != tmpVideoMediaInfo["value"]["releaseTag"]) {
					vidoReleaseTag = tmpVideoMediaInfo["value"]["releaseTag"];
				}

				// 删除视频媒体通道
				var bIsNeedDestroyWindow = false;
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
				var videoMediaWorkingInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				var iuserWindowId = 0;
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (undefined != windowToolbarInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["callee"]];
				}
				if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]]) {
					delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
				}
				if (undefined != videoMediaWorkingInfo) { //该视频窗口有业务正在使用
					if (undefined != videoMediaWorkingInfo["value"]["userWindowId"]) {
						iuserWindowId = videoMediaWorkingInfo["value"]["userWindowId"];
					}
					if (undefined != videoMediaWorkingInfo["value"]["isNeedDestroyWindow"] && true ==
						videoMediaWorkingInfo["value"]["isNeedDestroyWindow"]) { //用户需要释放该视频窗口
						bIsNeedDestroyWindow = true;
						delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[iuserWindowId.toString()];
					}
					delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				}
				if (true == bIsNeedDestroyWindow) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"isNeedDestroyWindow\":{1}, \"userWindowId\":{2}}}"
							.format(
								parseInt(value["cid"]), bIsNeedDestroyWindow, iuserWindowId
							);
				} else if (0 != iuserWindowId) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"userWindowId\":{1}}}"
							.format(
								parseInt(value["cid"]), iuserWindowId
							);
				} else {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}}"
							.format(
								parseInt(value["cid"])
							);
				}
				cloudICP.util.CleanThisRepeatsMonitor(value["caller"], value["callee"]);

				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}
				if (vidoReleaseTag) { // 创建流已经释放场景不需要重复通知释放消息
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.MONITOR) {
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "monitor";
					newEvent["value"]["releasetype"] = "self";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}

						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}

						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}

									cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"][
										"OnUnsubscribeConfFailure"
									].event = retEvent;
									sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);


					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, event);

				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["releasetype"] = "self";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "out";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "3013":
			case "3015":
			case "3014":
			case "3016": // 被叫号码不存在
			case "3017": // 对端服务不能使用
			case "3021": // 对端不在线
			case "3045": // 对端不支持该操作，可能是没有权限或者不支持该分辨率
			case "3044": // 本端不支持该操作，可能是没有权限
			case "3048": // 对端没有权限
			case "3022": // 对端没有权限
			case "2033": // 对端断电
				// 呼出失败事件

				// 释放 KMC 加密会话（若存在）- 呼出失败场景，在放音之前释放
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
					// 清除会话加密状态
					var callSession = cloudICP.util.callStatusMgr.allCalls[value["cid"]];
					if (callSession && callSession.encryptType === "E2EE") {
						callSession.encryptType = "";
						callSession.mikey = null;
					}
				}

				//停止振铃
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 停止振铃" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
					parseInt(value["cid"]), reqId
				);
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (undefined != value["callee"]) {
					var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
					if (undefined != windowToolbarInfo) {
						delete cloudICP.util.callStatusMgr.windowInfos[value["callee"]];
					}
					if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]]) {
						delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
					}
				}
				cloudICP.util.CleanThisRepeatsMonitor(value["caller"], value["callee"]);

				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:value["cid"]});

				} else {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				if (rsp == "3013") {
					//对端正在通话中
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '486' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '486' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":9, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "3014" || rsp == "3048" || rsp == "3021") {
					//对端无法接通
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '403' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '403' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":4, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "3016") {
					//对端号码不存在
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '404' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '404' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":5, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//本段没有权限
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '451' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '451' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":6, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//对端没有权限
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '452' })
						} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
							if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
								sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '452' }});
							}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":7, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "3015") {
					//对端无应答
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '480' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '480' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":8, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//对端正忙
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '486' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '486' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":9, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "3044" || rsp == "3022" || rsp == "2033" || rsp == "3045") {
					//拨打业务无法支持
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '488' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: '488' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":10, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);

						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				}


				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE, event, confInfo);

					newEvent["value"]["confId"] = confInfo["confInternalId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfFailure";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfFailure"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfFailure"]);
					break;
				}

				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.MONITOR) {
					callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "monitor";
					newEvent["eventName"] = "OnDialOutFailure";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, event);

				newEvent["value"]["calltype"] = "video";
				newEvent["eventName"] = "OnDialOutFailure";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
				break;
			case "3053": //mrs notify
				if (call && call.callType == callStatusMgr.VIDEOCONF && confInfo != undefined) {
					newEvent["value"]["confId"] = confInfo["confInternalId"];
				}
				newEvent["value"]["downloadurl"] = event["value"]["downloadurl"];
				newEvent["value"]["playurl"] = event["value"]["playurl"];
				newEvent["value"]["recordid"] = event["value"]["recordid"];
				newEvent["value"]["callid"] = event["value"]["callid"];
				newEvent["eventName"] = "MRSInfoNotify";
				this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"]);
				break;
			default:
				break;
		}
	} else {
		// 呼入方
		switch (rsp) {
			case "3002":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnDialInRinging", confInfo != undefined);
                    newEvent.extendParam.useDefaultPageId = true;
				}
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: 'In' })
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					if (!isEventMultiSubscribed("OnDialInRinging", confInfo != undefined)) {
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: 'In' }});
					}
				} else {
					var param =
						"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":1, \"delay\":0, \"duration\": 0, \"playcount\":0}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RINGING, event, confInfo, 'in');

					newEvent["value"]["confId"] = confInfo["confInternalId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfDialInRinging";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfDialInRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfDialInRinging"]);
					break;
				}
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RINGING, event, 'in');

				// 仅视频点呼（非会议）入呼下发 encryptType
				newEvent["value"]["encryptType"] = videoEncryptType;

				// 保存加密信息到呼叫会话
				cloudICP.util.callStatusMgr.saveCallEncryptInfo(videoCallId, cloudICP.util.callStatusMgr.VIDEO, videoEncryptType, videoMikey, value["caller"], value["callee"], 'in');

				// 视频响铃事件
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 视频响铃事件" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["src"] = "";
				newEvent["eventName"] = "OnDialInRinging";
				this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"]);
				break;
			// 视频点呼被acked事件
			case "3006":
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.util.log(undefined, {
						"logLevel": "error",
						"logMsg": "fmt： " + value["fmt"]
					});
					// 关闭振铃声
					if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
						let logContent = value["cid"] + " 关闭振铃声" ;
						cloudICP.util.serverLogger("info", logContent);
					}
					cloudICP.noplugin.closeRingtone(value["cid"]);

					var callStatusMgr = cloudICP.util.callStatusMgr;
					var call = callStatusMgr.allCalls[event["value"]["cid"]];
					const windowInfos = callStatusMgr.windowInfos[value["cid"]];
					const opt = windowInfos["opt"];
					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let VideoCapture = null;
						let MspPlayer = null;
						// let videoDomObj = {};
						let captureContainerID = null;
						let playerContainerID = null;
						var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
							
						if (opt == undefined) {
							playerContainerID = windowInfos["playerContainerID"];
						}
						const { width, height } = cloudICP.noplugin.getFmt(value["fmt"]);
						// 视频点呼
						if (call && (call.callType == callStatusMgr.VIDEO || call.callType == callStatusMgr.VIDEOCONF)) {
							await cloudICP.dispatch.noplugin.getDeciveDetail();//每次音视频业务都重新获取一次录音、摄像头、扬声器设备
							// 创建容器
							if (opt == undefined) {
								// captureContainerID = windowInfos["captureContainerID"];
								captureContainerID = cloudICP.noplugin.createDom(playerContainerID);
							}
							VideoCapture = new window.VideoCapture({
								// 设置语言为中文
								lang: 'zh',
            					showToast:false,
								// 设置数据格式（可选 YUV 或 H264），浏览器不支持 WebCodecs 时自动回退 YUV 软编码
								dataFormat: cloudICP.dispatch.noplugin.getUploadEncodeFormat(),
								audioOutputFormat: Number(value["audio"]),
								ssrcVideo: value["video_ssrc"],
								ssrcAudio: value["audio_ssrc"],
								debugH264AndPcm: {
									debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
									containerBox: null,
									downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
									rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
								},
								// 处理错误
								onError: (message, error) => {
									console.error('采集错误:', message, error);
								},
								// 处理成功
								onSuccess: message => {
									console.log('操作成功:', message);
									if (sessionStorage.getItem('isLog')) {
										VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
										VideoCapture.setWasmLog(103, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
									}
								},
								// 处理媒体数据
								onData: videoData => {
									//   判断连接是否建立，建立的话发送rtp
									if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
										_mediaWssMap.get(value["cid"])["connect"].send(videoData);
									}
								},
								previewElement: captureContainerID,
                                videoConfLocalWindow: call.callType == callStatusMgr.VIDEOCONF ? cloudICP.config["videoConfLocalWindow"] : true,
								preview: true,
								renderConverterYUV: false,
								microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
								// renderConverterYUVBox: videoContainer,
							});
							// 静默生产端门控：通道可发送才编码静默音/帧（真实音视频编码路径不受影响）
							bindCaptureSendGate(VideoCapture, value["cid"]);
							// 初始化并开始采集
							await VideoCapture.init({
								video: opt == "audioAccept" ? false : cloudICP.dispatch.device.videoDevices.length > 0,
								// 业务需要视频（非 audioAccept）：无摄像头时由静默帧保活
								silentVideo: opt !== "audioAccept",
								audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
									sampleRate: 8000,
									channels: 1
								} : false),
								videoConstraints: {
									width: width > cloudICP.dispatch.device.width ? cloudICP.dispatch.device.width : width,
									height: height > cloudICP.dispatch.device.height ? (cloudICP.dispatch.device.width * 9) / 16 : height,
									frameRate: { ideal: cloudICP.dispatch.device.frameRate || 25 }
								},
								facingMode: 'user' // 使用前置摄像头
							});

							VideoCapture.start();

						}
						// 初始化 MspPlayer			
						mspPlayConfig.containerBox = playerContainerID;
						mspPlayConfig.canvasWidth = width;
						mspPlayConfig.canvasHeight = height;
						mspPlayConfig.showControls = false; // 传入参数决定是否显示播放控制栏
						mspPlayConfig.rtpConfig = { cid: value["cid"] };
						mspPlayConfig.videoFormat = value["videopttype"] == '102' ? 'h264' : 'h265'; // h264 或 h265，目前仅支持这两个
						mspPlayConfig.videoPtType = parseInt(value["videopttype"]);
                        mspPlayConfig.videoResizeMode = parseInt(value["videoResizeMode"]);
                        mspPlayConfig.demo_wssflow_enable = cloudICP.config["demo_wssflow_enable"];
						mspPlayConfig.playerDebug = {
							isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
						};
						mspPlayConfig.playerConfig = {
							audioConfig: {
								inputCodec: 'Int16',
								channels: 1,
								sampleRate: 8000,
								flushTime: 20,
								audioVolume: 0.5,
								deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
							},
							playConfig: {
								decodeType: resolveDecodeType(cloudICP.config.decodeType),
								systemType : cloudICP.config.systemType,
							},
							mediaMode: {
								video: opt == "audioAccept" ? false : true,
								audio: true
							}
						};
						await cloudICP.dispatch.noplugin.checkVideoDecodeSupport(mspPlayConfig); // 浏览器不支持 webcodecs 时回退 wasm 解码
						MspPlayer = new window.MspPlayer(mspPlayConfig);
						delete mspPlayConfig.containerBox;
						mspPlayConfig.decodeMode = MspPlayer.decodeMode;
						mspPlayConfig.useWebcodecs = MspPlayer.useWebcodecs;
						const wssObj = {
							"cid": value["cid"],
							"connect": _mediaSDKServerWs,
							"player": MspPlayer,
							"capture": VideoCapture,
							"type": "audioAndVideo",
						};
						_mediaWssMap.set(value["cid"], wssObj);
						return MspPlayer;
					}
					cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audioAndVideo", hanndleData);

					if (call && call.callType == callStatusMgr.MONITOR) {
						newEvent["value"]["calltype"] = "monitor";
						newEvent["value"]["src"] = "";
						newEvent["value"]["direction"] = value["direction"];
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
						newEvent["value"]["calltype"] = "dispatch";
						newEvent["value"]["src"] = value["uri"];
						newEvent["value"]["direction"] = "in";
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == callStatusMgr.VIDEOCONF) {
						newEvent["value"]["confId"] = call["confId"];
						newEvent["value"]["isVideo"] = "true";
						newEvent["value"]["fmt"] = value["fmt"];
						newEvent["eventName"] = "OnConfConnect";
						this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);						
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "sub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnSubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
		
								} else {
									cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					} else {
						newEvent["value"]["calltype"] = "video";
						newEvent["eventName"] = "OnCallConnect";
						// 上报事件中携带 encryptType 加密类型参数（不加密时为空字符串）
						newEvent["value"]["encryptType"] = videoEncryptType;
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行					
					// 停止振铃声					
					if (reqId == undefined || reqId == '' || reqId == '0') {
						reqId = setDefaultPageId("OnCallConnect", isConfByCid(value["cid"], true));
                        newEvent.extendParam.useDefaultPageId = true;
					}
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});


					var callStatusMgr = {};
					callStatusMgr.VIDEO = cloudICP.util.callStatusMgr.VIDEO;
					callStatusMgr.VIDEOCONF = cloudICP.util.callStatusMgr.VIDEOCONF;
					var call = cloudICP.util.callStatusMgr.allCalls[event["value"]["cid"]];
					const windowInfos = cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
					const opt = windowInfos["opt"];

					// 建立音视频连接
					value.rsp = 3006;
					value.websocketType = "audioAndVideo";
					value.callStatusMgr = callStatusMgr;
					value.call = call;
					value.windowInfos = windowInfos;
					value.windowToolbarInfo = windowToolbarInfo;
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});

					if (call && call.callType == cloudICP.util.callStatusMgr.MONITOR) {
						newEvent["value"]["calltype"] = "monitor";
						newEvent["value"]["src"] = "";
						newEvent["value"]["direction"] = value["direction"];
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == cloudICP.util.callStatusMgr.VIDEODISPATCH) {
						newEvent["value"]["calltype"] = "dispatch";
						newEvent["value"]["src"] = value["uri"];
						newEvent["value"]["direction"] = "in";
						newEvent["value"]["ptz"] = value["ptz"];
						newEvent["value"]["mute"] = value["mute"];
						newEvent["eventName"] = "OnCallConnect";
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					} else if (call && call.callType == cloudICP.util.callStatusMgr.VIDEOCONF) {
						newEvent["value"]["confId"] = call["confId"];
						newEvent["value"]["isVideo"] = "true";
						newEvent["value"]["fmt"] = value["fmt"];
						newEvent["eventName"] = "OnConfConnect";
						this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);						
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "sub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnSubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
		
								} else {
									cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					} else {
						newEvent["value"]["calltype"] = "video";
						newEvent["eventName"] = "OnCallConnect";
						// 上报事件中携带 encryptType 加密类型参数（不加密时为空字符串）
						newEvent["value"]["encryptType"] = videoEncryptType;
						this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					}
				} else {
					// 停止振铃
					if (reqId == undefined || reqId == '' || reqId == '0') {
						reqId = setDefaultPageId("OnCallConnect", isConfByCid(value["cid"], true));
                        newEvent.extendParam.useDefaultPageId = true;
					}

					newEvent["value"]["caller"] = from;
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				// 建立音频媒体通道
				if (value["local_audio"] != "0.0.0.0,0" && value["server_audio"] != "0.0.0.0,0") {
					let localArr = value["local_audio"].split(",");
					let serverArr = value["server_audio"].split(",");

					var user = cloudICP.userInfo["isdn"];
					var peerUser = value["callee"];
					if (user == peerUser) {
						peerUser = value["caller"];
					}

					var callNumber;
					if (event["value"]["callee"] != cloudICP.userInfo["isdn"]) {
						callNumber = event["value"]["callee"]
					} else {
						callNumber = event["value"]["caller"];
					}

					var param =
						"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"number\": \"{7}\", \"user\":\"{8}\", \"peerUser\":\"{9}\"}}, \"reqId\": \"{10}\"}"
							.format(
								parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[
							1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(callNumber),
								user,
								peerUser,
								reqId
							)

				// 注入 E2EE 加密参数到 msp_create_audio_channel（视频点呼场景）
				if (videoIsEncrypt || videoEncryptType) {
					try {
						var paramObj = JSON.parse(param);
						// C++ 侧 msp_service_media.cpp 从 param["mediaInfo"] 读取加密参数，
						// 且只有 encType == ENCRYPTION_GETKEY_FROMKMC(2) 时才会读取 kmcSessionId
						if (!paramObj.param.mediaInfo) paramObj.param.mediaInfo = {};
						paramObj.param.mediaInfo.isEncrypt = videoIsEncrypt;
						if (videoIsEncrypt) {
							paramObj.param.mediaInfo.encType = 2; // ENCRYPTION_GETKEY_FROMKMC
							var kmcSid = cloudICP["_currentKmcSessionId"];
							if (kmcSid !== null && kmcSid !== undefined) {
								paramObj.param.mediaInfo.kmcSessionId = kmcSid;
							}
						}

						param = JSON.stringify(paramObj);
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": "delVideoNotify: encrypt params injected for audio channel, cid=" + videoCallId
						});
					} catch (e) {
						cloudICP.util.log(tabPageId, {
							"logLevel": "error",
							"logMsg": "delVideoNotify: failed to inject encrypt params for audio channel: " + e.message
						});
					}
				} else {
					// ===== 主叫"回落明文"：收到 BCC 200 OK 未携带加密标识 =====
					// 区分两种"无标识"场景，勿混淆：
					//  - 主叫（呼出，value["caller"]==自身isdn）：收到 BCC 200 OK 无标识 → 明文降级，释放 dial 阶段已建的 KMC 会话。
					//  - 被叫（入呼）：其 200 OK（SDK→BCC）本就不带标识（设计如此，复用 INVITE mikey），
					//    被叫 connect 缺标识时由顶部"回落读 allCalls[cid]"补 mikey → 仍 E2EE，不在此释放。
					if (value["caller"] == cloudICP.userInfo["isdn"]) {
					if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited &&
						cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
						var vidConnFallbackKmcSid = cloudICP["_currentKmcSessionId"];
						cloudICP.kmcClient.releaseSession(vidConnFallbackKmcSid).catch(function() {});
						cloudICP["_currentKmcSessionId"] = null;
					}
						cloudICP.util.log(tabPageId, {
							"logLevel": "info",
							"logMsg": "delVideoNotify: 主叫回落明文，释放 KMC 会话, cid=" + videoCallId
						});
					}
				}

				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				}

				// 建立视频媒体通道
				if (value["local_video"] != "0.0.0.0,0" && value["server_video"] != "0.0.0.0,0") {
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]] = event;

					var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
					var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
					var iuserWindowId = 0;
					var ishowToolbar = 1;
					var ibuttonIDs = 0;
					var bHide = false;
					var bEnableDrag = true;
					var iWidth = 640;
					var iHeight = 480;
					var iPosX = 400;
					var iPosY = 400;
					var fmtType = "TIN";
					var windowMode = cloudICP.config["mode"];
					var videoConfLocalWindow = null;
					var videoResizeMode = cloudICP.config["videoResizeMode"];
					if ((undefined != value["confId"]) && (undefined != cloudICP.config["videoConfLocalWindow"])) {
						videoConfLocalWindow = cloudICP.config["videoConfLocalWindow"];
					}
					if (!!windowToolbarInfo) {
						if (undefined != windowToolbarInfo["userWindowId"]) {
							iuserWindowId = parseInt(windowToolbarInfo["userWindowId"]);
							cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["userWindowId"] =
								iuserWindowId;
							newEvent["value"]["userWindowId"] = iuserWindowId;
						}
						if (undefined != windowToolbarInfo["showToolbar"]) {
							ishowToolbar = parseInt(windowToolbarInfo["showToolbar"]);
						}
						if (undefined != windowToolbarInfo["buttonIDs"]) {
							ibuttonIDs = parseInt(windowToolbarInfo["buttonIDs"]);
						}
						if (undefined != windowToolbarInfo["mode"]) {
							windowMode = windowToolbarInfo["mode"].toString();
						}
						if (undefined != windowToolbarInfo["fmtType"]) {
							fmtType = windowToolbarInfo["fmtType"].toString();
						}
						if (undefined != windowToolbarInfo["width"]) {
							iWidth = parseInt(windowToolbarInfo["width"]);
						}
						if (undefined != windowToolbarInfo["height"]) {
							iHeight = parseInt(windowToolbarInfo["height"]);
						}
						if (undefined != windowToolbarInfo["posX"]) {
							iPosX = parseInt(windowToolbarInfo["posX"]);
						}
						if (undefined != windowToolbarInfo["posY"]) {
							iPosY = parseInt(windowToolbarInfo["posY"]);
						}
						if (undefined != windowToolbarInfo["hide"]) {
							bHide = Boolean(windowToolbarInfo["hide"]);
						}
						if (undefined != windowToolbarInfo["enableDrag"]) {
							bEnableDrag = Boolean(windowToolbarInfo["enableDrag"]);
						}
						if (undefined != windowToolbarInfo["videoConfLocalWindow"]) {
							videoConfLocalWindow = windowToolbarInfo["videoConfLocalWindow"];
						}
					}
					if ((!!windowInfo) && (!!windowInfo["iCid"])) {
						if (undefined != windowInfo["userWindowId"]) {
							iuserWindowId = parseInt(windowInfo["userWindowId"]);
							cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["userWindowId"] =
								iuserWindowId;
							newEvent["value"]["userWindowId"] = iuserWindowId;
						}
						if (undefined != windowInfo["showToolbar"]) {
							ishowToolbar = parseInt(windowInfo["showToolbar"]);
						}
						if (undefined != windowInfo["buttonIDs"]) {
							ibuttonIDs = parseInt(windowInfo["buttonIDs"]);
						}
						if (undefined != windowInfo["mode"]) {
							windowMode = windowInfo["mode"].toString();
						}
						if (undefined != windowInfo["fmtType"]) {
							fmtType = windowInfo["fmtType"].toString();
						}
						if (undefined != windowInfo["width"]) {
							iWidth = parseInt(windowInfo["width"]);
						}
						if (undefined != windowInfo["height"]) {
							iHeight = parseInt(windowInfo["height"]);
						}
						if (undefined != windowInfo["posX"]) {
							iPosX = parseInt(windowInfo["posX"]);
						}
						if (undefined != windowInfo["posY"]) {
							iPosY = parseInt(windowInfo["posY"]);
						}
						if (undefined != windowInfo["videoConfLocalWindow"]) {
							videoConfLocalWindow = windowInfo["videoConfLocalWindow"];
						}
						if (undefined != windowInfo["hide"]) {
							bHide = Boolean(windowInfo["hide"]);
						}
						if (undefined != windowInfo["enableDrag"]) {
							bEnableDrag = Boolean(windowInfo["enableDrag"]);
						}
						if (undefined != windowInfo["videoResizeMode"]) {
							videoResizeMode = windowInfo["videoResizeMode"];
						}
					}

					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["hide"] = bHide;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["enableDrag"] = bEnableDrag;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["showToolbar"] = ishowToolbar;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["buttonIDs"] = ibuttonIDs;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["width"] = iWidth;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["height"] = iHeight;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["posX"] = iPosX;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["posY"] = iPosY;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["winMode"] = windowMode;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["fmtType"] = fmtType;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["direction"] = "in";
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["rsp"] = event["rsp"];
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["videoConfLocalWindow"] = videoConfLocalWindow;
					cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]]["value"]["videoResizeMode"] = videoResizeMode;

					if (0 != iuserWindowId) {
						param =
							"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"userWindowId\": {13}, \"videoResizeMode\": {15} }, \"reqId\":\"{14}\" }"
								.format(
									parseInt(value["cid"]), parseInt(value["cid"]), windowMode, iWidth, iHeight, iPosX,
									iPosY, bHide, bEnableDrag, 0, 0, ishowToolbar, ibuttonIDs, iuserWindowId, reqId, videoResizeMode
								);
					} else {
						param =
							"{\"description\":\"msp_create_video_window\", \"cmd\": 196610, \"param\":{\"resID\":{0}, \"windowName\": \"{1}\", \"mode\": \"{2}\", \"width\": {3}, \"height\": {4}, \"x\": {5}, \"y\":{6}, \"hide\": {7}, \"enableDrag\":{8}, \"scrollX\": {9}, \"scrollY\":{10}, \"showToolbar\": {11}, \"buttonIDs\": {12}, \"videoResizeMode\": {14} }, \"reqId\":\"{13}\" }"
								.format(
									parseInt(value["cid"]), parseInt(value["cid"]), windowMode, iWidth, iHeight, iPosX,
									iPosY, bHide, bEnableDrag, 0, 0, ishowToolbar, ibuttonIDs, reqId, videoResizeMode
								);
					}
					if (-1 == cloudICP.config["mode"].indexOf("explore")) {
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true); //modify_by_caohui
					}
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[value["cid"]];
				if (call) call.tabPageId = reqId;
				if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.CONNECTING, event, "", 'in');
					callStatusMgr.holdCall(value["cid"], reqId);
					break; //暂时不通知上层，等创建窗口成功后通知
				} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEODISPATCH, callStatusMgr.CONNECTING, event, 'in');
					break; //暂时不通知上层，等创建窗口成功后通知
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.CONNECTING, event, 'in');
				callStatusMgr.holdCall(value["cid"], reqId);

				//newEvent["value"]["calltype"] = "video";
				//newEvent["value"]["src"] = "";
				//newEvent["value"]["direction"] = "in";
				//newEvent["value"]["ptz"] = value["ptz"];
				//newEvent["value"]["mute"] = value["mute"];
				//newEvent["eventName"] = "OnCallConnect";
				//this.EVENT_LIST["VoiceNotify"]["OnCallConnect"](newEvent);
				break;
			case "3009":
				// DC挂断事件
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], true));
					newEvent.extendParam.useDefaultPageId = true;
				}

				// 释放 KMC 加密会话（若存在）；无论 KMC 是否就绪，业务释放后都清空会话标识，避免残留
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
				}

				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);
				// 对端挂起事件
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value: value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: value["cid"]});
				} else {
					//停止振铃
					newEvent["value"]["caller"] = from;
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				// 删除视频媒体通道
				var bIsNeedDestroyWindow = false;
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
				var videoMediaWorkingInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				var iuserWindowId = 0;
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (undefined != windowToolbarInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["callee"]];
				}
				if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]]) {
					delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
				}
				if (undefined != videoMediaWorkingInfo) { //该视频窗口有业务正在使用
					if (undefined != videoMediaWorkingInfo["value"]["userWindowId"]) {
						iuserWindowId = videoMediaWorkingInfo["value"]["userWindowId"];
					}
					if (undefined != videoMediaWorkingInfo["value"]["isNeedDestroyWindow"] && true ==
						videoMediaWorkingInfo["value"]["isNeedDestroyWindow"]) { //用户需要释放该视频窗口
						bIsNeedDestroyWindow = true;
						delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[iuserWindowId.toString()];
					}
					delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				}
				if (true == bIsNeedDestroyWindow) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"isNeedDestroyWindow\":{1}, \"userWindowId\":{2}}}"
							.format(
								parseInt(value["cid"]), bIsNeedDestroyWindow, iuserWindowId
							);
				} else if (0 != iuserWindowId) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"userWindowId\":{1}}}"
							.format(
								parseInt(value["cid"]), iuserWindowId
							);
				} else {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}}"
							.format(
								parseInt(value["cid"])
							);
				}
				cloudICP.util.CleanThisRepeatsMonitor(value["caller"], value["callee"]);

				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE, event, "", 'in');

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}

									cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"][
										"OnUnsubscribeConfFailure"
									].event = retEvent;
									sendEvent2Page(reqId, cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEODISPATCH, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["calltype"] = "dispatch";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["releasetype"] = "self";
					newEvent["value"]["src"] = event["value"]["uri"];
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, event, 'in');

				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["releasetype"] = "self";
				newEvent["value"]["src"] = "";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "3008":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], true));
                    newEvent.extendParam.useDefaultPageId = true;
				}
				cloudICP.util.callStatusMgr.delWssflowDemoMap(value["cid"]);
			case "3010":
			case "3013":
				// 对端拒接事件
				//停止振铃
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], true));
                    newEvent.extendParam.useDefaultPageId = true;
				}
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);

				// 释放 KMC 加密会话（若存在）- 被叫拒接场景
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
					// 清除会话加密状态
					var callSession = cloudICP.util.callStatusMgr.allCalls[value["cid"]];
					if (callSession && callSession.encryptType === "E2EE") {
						callSession.encryptType = "";
						callSession.mikey = null;
					}
				}

				newEvent["value"]["caller"] = from;
				var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
					parseInt(value["cid"]), reqId
				);
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]]) {
					delete cloudICP.util.callStatusMgr.videoMonitorWindowInfo[value["callee"]];
				}

				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value:value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value:value["cid"]});
				} else {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				// 删除音频媒体通道
				var param =
					"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
						.format(
							parseInt(value["cid"]), reqId
						)

				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

				// 删除视频媒体通道
				var bIsNeedDestroyWindow = false;
				var windowInfo = cloudICP.util.callStatusMgr.windowInfos[value["cid"]]; //视频点呼被动接听 、被动视频入会
				var windowToolbarInfo = cloudICP.util.callStatusMgr.windowInfos[value["callee"]]; //视频点呼、视频监控、主动入会
				var videoMediaWorkingInfo = cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				var iuserWindowId = 0;
				if (undefined != windowInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["cid"]];
				}
				if (undefined != windowToolbarInfo) {
					delete cloudICP.util.callStatusMgr.windowInfos[value["callee"]];
				}
				if (undefined != videoMediaWorkingInfo) { //该视频窗口有业务正在使用
					if (undefined != videoMediaWorkingInfo["value"]["userWindowId"]) {
						iuserWindowId = videoMediaWorkingInfo["value"]["userWindowId"];
					}
					if (undefined != videoMediaWorkingInfo["value"]["isNeedDestroyWindow"] && true ==
						videoMediaWorkingInfo["value"]["isNeedDestroyWindow"]) { //用户需要释放该视频窗口
						bIsNeedDestroyWindow = true;
						delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[iuserWindowId.toString()];
					}
					delete cloudICP.util.callStatusMgr.videoMediaInfoBuf[value["cid"]];
				}
				if (true == bIsNeedDestroyWindow) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"isNeedDestroyWindow\":{1}, \"userWindowId\":{2}}}"
							.format(
								parseInt(value["cid"]), bIsNeedDestroyWindow, iuserWindowId
							);
				} else if (0 != iuserWindowId) {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}, \"userWindowId\":{1}}}"
							.format(
								parseInt(value["cid"]), iuserWindowId
							);
				} else {
					param =
						"{\"description\":\"msp_delete_video_channel\", \"cmd\": 65540, \"param\":{\"resID\":{0}}}"
							.format(
								parseInt(value["cid"])
							);
				}
				cloudICP.util.CleanThisRepeatsMonitor(value["caller"], value["callee"]);

				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VIDEOCONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.RELEASE, event, "", 'in');

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "true";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}

									cloudICP.dispatch.event.EVENT_LIST["PhoneConfNotify"][
										"OnUnsubscribeConfFailure"
									].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEODISPATCH, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["calltype"] = "dispatch";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = event["value"]["uri"];
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.RELEASE, event, 'in');

				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["releasetype"] = "other";
				newEvent["value"]["src"] = "";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "3011":
				if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnDialInRinging");
                    newEvent.extendParam.useDefaultPageId = true;
				}
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: 'In' })
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					if (!isEventMultiSubscribed("OnDialInRinging")) {
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: 'In' }});
					}
				} else {
					var param =
						"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":1, \"delay\":0, \"duration\": 0, \"playcount\":0}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.VIDEODISPATCH, callStatusMgr.RINGING, event, 'in');

				newEvent["value"]["calltype"] = "dispatch";
				newEvent["eventName"] = "OnDialInRinging";
				newEvent["value"]["src"] = event["value"]["uri"];
				this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"]);
				break;
			case "3040":
				if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnConnectProceeding");
                    newEvent.extendParam.useDefaultPageId = true;
				}
				newEvent["value"]["caller"] = from;
				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEOCONF, callStatusMgr.NEW, event, "", 'in');
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VIDEODISPATCH) {
					callStatusMgr.updateCallStatus(callStatusMgr.VIDEODISPATCH, callStatusMgr.NEW, event, 'in');

					newEvent["value"]["calltype"] = "dispatch";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["src"] = event["value"]["uri"];
					newEvent["eventName"] = "OnConnectProceeding";
					this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VIDEO, callStatusMgr.NEW, event, 'in');

				newEvent["value"]["calltype"] = "video";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["src"] = "";
				newEvent["eventName"] = "OnConnectProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"]);
				break;
			case "3045":
				// 视频监控失败

				// 停止振铃
				newEvent["value"]["caller"] = from;
				var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
					parseInt(value["cid"]), reqId
				);

				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE,value: value["cid"]});

				} else {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.MONITOR, callStatusMgr.RELEASE, event, 'in');

				newEvent["value"]["calltype"] = "monitor";
				newEvent["eventName"] = "OnDialOutFailure";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
				break;
			case "3053": //mrs notify
				if (call && call.callType == callStatusMgr.VIDEOCONF && confInfo != undefined) {
					newEvent["value"]["confId"] = confInfo["confInternalId"];
				}
				newEvent["value"]["downloadurl"] = event["value"]["downloadurl"];
				newEvent["value"]["playurl"] = event["value"]["playurl"];
				newEvent["value"]["recordid"] = event["value"]["recordid"];
				newEvent["value"]["callid"] = event["value"]["callid"];
				newEvent["eventName"] = "MRSInfoNotify";
				this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"]);
				break;
			default:
				break;
		}
	}
}

/**
 * 处理组呼通知
 */
ICPSDK_Dispatch_Event.prototype.delGroupCallNotify = async function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var value = event["value"];

	if (event["opt"] == "speaker") {
		if (event["rsp"] == "1001") {
			var retEvent = {
				"eventName": "OnTalkingGroupCallStart",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"cid": event["value"]["cid"],
					"from": event["value"]["from"],
					"speaker": event["value"]["speaker"]
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallStart"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallStart"]);
		} else if (event["rsp"] == "1003") {
			// 组呼放权事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTSuccess",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"from": event["value"]["from"]
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTSuccess"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTSuccess"]);
		} else if (event["rsp"] == "1006") {
			// 建立音频媒体通道
			if (value["local"] != "0.0.0.0,0" && value["server"] != "0.0.0.0,0") {
				let localArr = value["local"].split(",");
				let serverArr = value["server"].split(",");

				var user = cloudICP.userInfo["isdn"];
				var peerUser = value["callee"];
				if (user == peerUser) {
					peerUser = value["caller"];
				}
				if (event.grpid) {
					peerUser = event.grpid;
				} 

				var param =
					"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"number\": \"{7}\",\"user\":\"{8}\", \"peerUser\":\"{9}\"}}, \"reqId\": \"{10}\"}"
						.format(
							parseInt(event["value"]["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0],
							serverArr[1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(event[
								"grpid"]), user, peerUser, reqId
						)
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let MspPlayer = null;
						let VideoCapture = null;

						if (user === value["speaker"]) {
							VideoCapture = new window.VideoCapture({
								// 设置语言为中文
								lang: 'zh',
            					showToast:false,
								// 设置数据格式（可选 YUV 或 H264）
								dataFormat: 'YUV',
								audioOutputFormat: Number(value["audio"]),
								ssrcAudio: value["audio_ssrc"],
								debugH264AndPcm: {
									debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
									downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
									rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
								},
								// 处理错误
								onError: (message, error) => {
									console.error('采集错误:', message, error);
								},
								// 处理成功
								onSuccess: message => {
									console.log('操作成功:', message);
								},
								// 处理媒体数据
								onData: videoData => {
									console.log("capture数据", videoData)
									if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
										_mediaWssMap.get(value["cid"])["connect"].send(videoData);
									}
								},
								// previewElement: videoDomObj.localVideoDiv,
								preview: false,
								renderConverterYUV: false,
								microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
								// renderConverterYUVBox: videoDomObj.remoteVideoDiv,
							});
							bindCaptureSendGate(VideoCapture, value["cid"]);
							// 初始化并开始采集
							await VideoCapture.init({
								video: false,
								audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
									sampleRate: 8000,
									channels: 1
								} : false),
								videoConstraints: {
									width: { ideal: cloudICP.dispatch.device.width || 1280 },
									height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
									frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
								},
								facingMode: 'user' // 使用前置摄像头
							});

							VideoCapture.start();

							const wssObj = {
								"cid": value["cid"],
								"grpid": event["grpid"],
								"connect": _mediaSDKServerWs,
								"player": null,
								"capture": VideoCapture,
								"type": "audio",
							};
							_mediaWssMap.set(value["cid"], wssObj);
						} else {
							// 判断群组是否静音
							let grpPauseStatus = false;
							if (cloudICP.util.includes(cloudICP.grpList, event["grpid"])) {
								grpPauseStatus = true
							}

							// 设置群组扬声器音量
							let audioVolume = 50;
							if (cloudICP.grpVolumeList[event["grpid"]] !== undefined) {
								audioVolume = cloudICP.grpVolumeList[event["grpid"]];
							}
							// 初始化 MspPlayer
							MspPlayer = new window.MspPlayer({
								showControls: false, // 传入参数决定是否显示播放控制栏
								rtpConfig: { cid: value["cid"] },
								videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
								playerDebug: {
									isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
								},
								playerConfig: {
									audioConfig: {
										inputCodec: 'Int16',
										channels: 1,
										sampleRate: 8000,
										flushTime: 20,
										audioVolume: Number(audioVolume) / 100,
										deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
									},
									playConfig: {
										decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
										systemType : cloudICP.config.systemType,
									},
									mediaMode: {
										video: false,
										audio: true
									}
								},
								pauseStatus: grpPauseStatus
							});
							const wssObj = {
								"cid": value["cid"],
								"grpid": event["grpid"],
								"connect": _mediaSDKServerWs,
								"player": MspPlayer,
								"capture": null,
								"type": "audio",
							};
							_mediaWssMap.set(value["cid"], wssObj);
						}
						return MspPlayer;
					}

					if (!_mediaWssMap.has(value["cid"])) cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audio", hanndleData);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					// 设置群组扬声器音量
					let audioVolume = 50;
					if (cloudICP.grpVolumeList[event["grpid"]] !== undefined) {
						audioVolume = cloudICP.grpVolumeList[event["grpid"]];
					}
					// 判断群组是否静音
					let grpPauseStatus = false;
					if (cloudICP.util.includes(cloudICP.grpList, event["grpid"])) {
						grpPauseStatus = true
					}
					value.rsp = 1006;
					value.websocketType = "audio";
					value.audioVolume = audioVolume;
					value.grpPauseStatus = grpPauseStatus;
					value.grpid = event['grpid'];
					value.user = cloudICP.userInfo["isdn"];
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});
				} else {
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				cloudICP.dispatch.group.current_groupcall_num += 1;
			}

			var callStatusMgr = cloudICP.util.callStatusMgr;
			var call = callStatusMgr.allCalls[event["value"]["cid"]];
			if (call) call.tabPageId = reqId;
			if (event.value?.speaker != cloudICP.userInfo["isdn"]) {
				callStatusMgr.updateCallStatus(callStatusMgr.GROUP, callStatusMgr.NEW, event, 'in');
			} else {
				callStatusMgr.updateCallStatus(callStatusMgr.GROUP, callStatusMgr.NEW, event);
			}

			// 组呼开始事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTStart",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"cid": event["value"]["cid"],
					"from": event["value"]["from"],
					"speaker": event["value"]["speaker"]
				}
			}
            if (event.value.callid) {
                retEvent.value.callid = event.value.callid;
            }

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTStart"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTStart"]);
			// 判断该群组是否被静音，如果在列表中则被静音
			if (-1 == cloudICP.config["mode"].indexOf("explore")) {
				if (cloudICP.util.includes(cloudICP.grpList, event["grpid"])) {
					var meidaSDKparam = "{\"description\":\"msp_quite_audio_channel\", \"cmd\": 65543, \"param\":{\"resID\": {0}, \"peerID\": {0}, \"quiet\":true}}".format(
						parseInt(event["value"]["cid"]), parseInt(event["grpid"])
					);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
				} else {
					if (cloudICP.grpVolumeList[event["grpid"]]) {
						var meidaSDKparam = "{\"description\":\"msp_set_audio_Volume\", \"cmd\": 65545, \"param\":{\"resID\": {0}, \"peerID\": {1}, \"newVolume\": {2} }}".format(
							parseInt(event["value"]["cid"]), parseInt(event["grpid"]), parseFloat(cloudICP.grpVolumeList[event["grpid"]])
						);
					} else {
						var meidaSDKparam = "{\"description\":\"msp_set_audio_Volume\", \"cmd\": 65545, \"param\":{\"resID\": {0}, \"peerID\": {1}, \"newVolume\": {2} }}".format(
							parseInt(event["value"]["cid"]), parseInt(event["grpid"]), "50"
						);
					}
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(meidaSDKparam, true);
				}
			}

			// 添加grpid和cid对到grdList中，用于管理组呼静音
			cloudICP.grpCidList[event["grpid"]] = event["value"]["cid"];
		} else if (event["rsp"] == "1011") {
			// 免插件模式下，组呼放权后，未释放前重新拉起组呼
			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {

				let MspPlayer = null;
				let VideoCapture = null;

				if (cloudICP.userInfo["isdn"] === event["value"]["speaker"]) {
					// 组呼语音流格式为pcm
					let audioOutputFormat = 8;
					VideoCapture = new window.VideoCapture({
						// 设置语言为中文
						lang: 'zh',
            			showToast:false,
						// 设置数据格式（可选 YUV 或 H264）
						dataFormat: 'YUV',
						audioOutputFormat: audioOutputFormat,
						ssrcAudio: value["audio_ssrc"],
						debugH264AndPcm: {
							debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
							downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
							rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
						},
						// 处理错误
						onError: (message, error) => {
							console.error('采集错误:', message, error);
						},
						// 处理成功
						onSuccess: message => {
							console.log('操作成功:', message);
						},
						// 处理媒体数据
						onData: videoData => {
							if (_mediaWssMap.has(event["cid"]) && _mediaWssMap.get(event["cid"])?.connect?.readyState === 1) {
								_mediaWssMap.get(event["cid"])["connect"].send(videoData);
							}
						},
						preview: false,
						renderConverterYUV: false,
						microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
					});
					bindCaptureSendGate(VideoCapture, event["cid"]);
					// 初始化并开始采集
					await VideoCapture.init({
						video: false,
						audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
							sampleRate: 8000,
							channels: 1
						} : false),
						videoConstraints: {
							width: { ideal: cloudICP.dispatch.device.width || 1280 },
							height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
							frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
						},
						facingMode: 'user' // 使用前置摄像头
					});

					VideoCapture.start();
					if (_mediaWssMap.has(event["cid"])) {
						let obj = _mediaWssMap.get(event["cid"]);
						obj["capture"] = VideoCapture;
						obj["player"].stop();
						obj["player"] = null;
					}
				} else {
					let grpPauseStatus = false;
					if (cloudICP.util.includes(cloudICP.grpList, event["grpid"])) {
						grpPauseStatus = true
					}

					// 设置群组扬声器音量
					let audioVolume = 50;
					if (cloudICP.grpVolumeList[event["grpid"]] !== undefined) {
						audioVolume = cloudICP.grpVolumeList[event["grpid"]];
					}
					// 初始化 MspPlayer
					MspPlayer = new window.MspPlayer({
						showControls: false, // 传入参数决定是否显示播放控制栏
						rtpConfig: { cid: event["cid"] },
						videoFormat: 'h264', // h264 或 h265，目前仅支持这两个
						playerDebug: {
							isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
						},
						playerConfig: {
							audioConfig: {
								inputCodec: 'Int16',
								channels: 1,
								sampleRate: 8000,
								flushTime: 20,
								audioVolume: Number(audioVolume) / 100,
								deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
							},
							playConfig: {
								decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
								systemType : cloudICP.config.systemType,
							},
							mediaMode: {
								video: false,
								audio: true
							}
						},
						pauseStatus: grpPauseStatus
					});
					if (_mediaWssMap.has(event["cid"])) {
						let obj = _mediaWssMap.get(event["cid"]);
						obj["player"] = MspPlayer;
						obj["grpid"] = event["grpid"];
						obj["capture"]?.stop();
						obj["capture"] = null;
						cloudICP.dispatch.noplugin.receiveRTPData(event["cid"]);
					}
				}
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				// 设置群组扬声器音量
				let audioVolume = 50;
				if (cloudICP.grpVolumeList[event["grpid"]] !== undefined) {
					audioVolume = cloudICP.grpVolumeList[event["grpid"]];
				}
				// 判断群组是否静音
				let grpPauseStatus = false;
				if (cloudICP.util.includes(cloudICP.grpList, event["grpid"])) {
					grpPauseStatus = true
				}
				value.rsp = 1011;
				value.websocketType = "audio";
				value.audioVolume = audioVolume;
				value.grpPauseStatus = grpPauseStatus;
				value.grpid = event['grpid'];
				value.user = cloudICP.userInfo["isdn"];
				value.cid = event["cid"];
				sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});
			}
			// 组呼权限更新通知
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTNotify",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"name": event["value"]["name"],
					"speaker": event["value"]["speaker"]
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTNotify"]);
		} else if (event["rsp"] == "1012") {
			sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {
				funcId: FUNCID_ENUM.STOPCAPTUREBYCID,
				value:event["value"]["cid"],
			});
			// 无人占权事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTIdle",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
				}
			}

			if (cloudICP.dispatch.group.isCurrentPtt["grpid"] == event["grpid"]) {
				cloudICP.dispatch.group.isCurrentPtt = {
					"grpid": event["isdn"],
					"isPtt": false
				};
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTIdle"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTIdle"]);
		}
	} else if (event["opt"] = "state") {
		if (event["rsp"] == "1007") {
			// 退出组呼成功
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var groupCid = callStatusMgr.groupCallMgr[event["grpid"]]
			cloudICP.util.callStatusMgr.delMediaModeInfo(groupCid);

			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				// 关闭连接
				cloudICP.dispatch.noplugin.closeMspPlayerAndDom(groupCid);
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: groupCid});
			} else {
				// 删除音频媒体通道
				var param = "{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
					.format(
						parseInt(groupCid), reqId
					)
	
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
			}

			cloudICP.dispatch.group.current_groupcall_num -= 1;
			if (cloudICP.dispatch.group.isCurrentPtt["grpid"] == event["grpid"]) {
				cloudICP.dispatch.group.isCurrentPtt = {
					"grpid": event["grpid"],
					"isPtt": false
				};
			}

			// 组呼关闭事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallStop",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
				}
			}
			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallStop"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallStop"]);
		} else if (event["rsp"] == "1008") {
			// 删除音频媒体通道
			var callStatusMgr = cloudICP.util.callStatusMgr;
			var groupCid = callStatusMgr.groupCallMgr[event["grpid"]]
			cloudICP.util.callStatusMgr.delMediaModeInfo(groupCid);

			if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
				// 关闭连接
				cloudICP.dispatch.noplugin.closeMspPlayerAndDom(groupCid);
			} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
				sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: groupCid});
			} else {
				var param = "{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
					.format(
						parseInt(groupCid), reqId
					)
	
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
			}
			cloudICP.dispatch.group.current_groupcall_num -= 1;

			// 组呼关闭事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallRelease",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"cid": event["cid"],
				}
			}
			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallRelease"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallRelease"]);
			// 删除grpCidList中对应的item
			delete cloudICP.grpCidList[event["grpid"]];
		} else if (event["rsp"] == "1005") {
			// 组呼抢权失败事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTFailure",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
				}

			}
			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTFailure"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTFailure"]);
		} else if (event["rsp"] == "1017") {
			// 组呼发起失败事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallFailure",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
				}
			}
			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallFailure"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallFailure"]);
		} else if (event["rsp"] == "1003") {
			// 组呼请求事件
			var retEvent = {
				"eventName": "OnTalkingGroupCallPTTSuccess",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"from": event["from"],
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTSuccess"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupCallPTTSuccess"]);
		} else if (event["rsp"] == "1014") {
			// 紧急组呼通知
			var retEvent = {
				"eventName": "OnTalkingGourpEmergencyCallStart",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"name": event["value"]["name"],
					"speaker": event["value"]["speaker"],
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGourpEmergencyCallStart"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGourpEmergencyCallStart"]);
		} else if (event["rsp"] == "1028") { //mrs notify
			var retEvent = {
				"eventName": "GroupMRSInfoNotify",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"cid": event["value"]["cid"],
					"downloadurl": event["value"]["downloadurl"],
					"playurl": event["value"]["playurl"],
					"recordid": event["value"]["recordid"],
					"callid":  event["value"]["callid"]
				}
			};
			this.EVENT_LIST["GroupCallNotify"]["GroupMRSInfoNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["GroupMRSInfoNotify"]);
		} else if (event["rsp"] == "1015") {
			// 普通组呼 切换为 紧急组呼
			var retEvent = {
				"eventName": "OnTalkingGroupEmergencyCallUpdate",
				"rsp": event["rsp"],
				"value": {
					"grpid": event["grpid"],
					"name": event["value"]["name"],
					"speaker": event["value"]["speaker"],
				}
			}

			this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupEmergencyCallUpdate"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnTalkingGroupEmergencyCallUpdate"]);
		}
	}
}

/**
 * 处理资源状态通知
 */
ICPSDK_Dispatch_Event.prototype.delResourceNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var opt = event["opt"];
	var statusValue = event["statusvalue"];
	var statusType = event["statustype"];
	switch (statusType) {
		case "18":
			cloudICP.util.callStatusMgr.updateUserStatus(event);

			var retEvent = {
				"eventName": "OnUserStatusNotify",
				"list": [{
					"isdn": event["value"]["isdn"],
					"peerid": event["value"]["peerid"],
					"statustype": event["statustype"],
					"statusvalue": event["statusvalue"],
					"calltype": event["value"]["calltype"]
				}]
			};
			this.EVENT_LIST["VoiceNotify"]["OnUserStatusNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnUserStatusNotify"]);
			break;
		case "20":
			if (statusValue == "4005") {
				var retEvent = {
					"eventName": "OnDiscreetlistenStart",
					"rsp": "0",
					"value": {
						"to": event["value"]["isdn"]
					}
				};
				this.EVENT_LIST["VoiceNotify"]["OnDiscreetlistenStart"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDiscreetlistenStart"]);
			} else if (statusValue == "4006") {
				var retEvent = {
					"eventName": "OnDiscreetlistenStop",
					"rsp": "0",
					"value": {
						"to": event["value"]["isdn"]
					}

				};
				this.EVENT_LIST["VoiceNotify"]["OnDiscreetlistenStop"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDiscreetlistenStop"]);
				// // 关闭侦听ws连接
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(event["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: event["cid"]});
				}
			}
			break;
		case "21":
			if (statusValue == "4026") {
				var retEvent = {
					"eventName": "OnTalkingGroupMemberChangeFailure",
					"rsp": event["value"]["cause"],
					"value": {
						"grpid": event["value"]["attaching"],
						"isdn": event["isdn"],
					}

				};
				this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChangeFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChangeFailure"]);
			} else if (statusValue == "4024") {
				var retEvent = {
					"eventName": "OnDynamicGroupChangeSuccess",
					"rsp": event["value"]["cause"],
					"value": {
						"grpid": event["value"]["attaching"],
						"isdn": event["user"],
					}

				};
				this.EVENT_LIST["GroupNotify"]["OnDynamicGroupChangeSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnDynamicGroupChangeSuccess"]);
			}
			break;
		case "22":
			if (statusValue == "4021" || statusValue == "4022" || statusValue == "4023") {
				var retEvent = {
					"eventName": "OnVideoDispatchStatusNotify",
					"rsp": event["statusvalue"],
					"value": {
						"src": event["value"]["camid"],
						"peerid": event["value"]["peerid"],
					}

				};
				this.EVENT_LIST["VideoNotify"]["OnVideoDispatchStatusNotify"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VideoNotify"]["OnVideoDispatchStatusNotify"]);
			}
			break;
		case "24":
			if (statusValue == "4036" || statusValue == "4038" || statusValue == "4044" || statusValue == "4045") {
				var retEvent = {
					"eventName": "OnChangePatchGroupMemberFailure",
					"rsp": "0",
					"value": {
						"grpid": event["isdn"],
						"isdn": event["value"]["memberid"],
						"rsp": event["value"]["cause"],
						"opt": (statusValue == "4036" || statusValue == "4044") ? "create" : "delete"
					}

				};
				this.EVENT_LIST["GroupNotify"]["OnChangePatchGroupMemberFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnChangePatchGroupMemberFailure"]);
			}
			if (statusValue == "4035" || statusValue == "4037") {
				var retEvent = {
					"eventName": "OnChangePatchGroupMemberSucess",
					"rsp": "0",
					"value": {
						"grpid": event["isdn"],
						"isdn": event["value"]["memberid"],
						"rsp": event["value"]["cause"],
						"opt": statusValue == "4035" ? "create" : "delete"
					}
				};
				this.EVENT_LIST["GroupNotify"]["OnChangePatchGroupMemberSucess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnChangePatchGroupMemberSucess"]);
			}
			if (statusValue == "4031" || statusValue == "4033") {
				var retEvent = {
					"eventName": "OnPatchGroupOptSuccess",
					"rsp": "0",
					"value": {
						"grpid": event["isdn"],
						"rsp": event["value"]["cause"],
						"opt": statusValue == "4031" ? "create" : "delete"
					}

				};
				this.EVENT_LIST["GroupNotify"]["OnPatchGroupOptSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnPatchGroupOptSuccess"]);
			}
			if (statusValue == "4032" || statusValue == "4034" || statusValue == "4042" || statusValue == "4043") {
				//派接组创建失败
				var retEvent = {
					"eventName": "OnPatchGroupOptFailed",
					"rsp": "0",
					"value": {
						"grpid": event["isdn"],
						"rsp": event["value"]["cause"],
						"opt": (statusValue == "4032" || statusValue == "4042") ? "create" : "delete"
					}

				};
				this.EVENT_LIST["GroupNotify"]["OnPatchGroupOptFailed"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnPatchGroupOptFailed"]);
				return;
			}
			break;
		case "29":
			var retEvent = {
				"eventName": "OnVDMStatusNotify",
				"rsp": event["statusvalue"]
			};
			this.EVENT_LIST["MSPNotify"]["OnVDMStatusNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["MSPNotify"]["OnVDMStatusNotify"]);
			break;
		case "30":
			if (statusValue == "4090") {
				// 创会成功
				var retEvent = {
					"eventName": "OnCreateConfSuccess",
					"rsp": "0",
					"value": {
						"confExternalId":event["value"]["confExternalId"],
						"confId": event["value"]["confInternalId"],
						"passcode": event["value"]["passcode"],
						"unifiedAccessCode": event["value"]["unifiedAccessCode"],
						"isVideo": event["value"]["isVideo"],
						"url": event["value"]["url"]
					}
				};

				cloudICP.util.callStatusMgr.updateConfInfo(retEvent["value"], true);

				if (undefined != event["value"]["time"] && undefined != event["value"]["timeZone"]) {
					retEvent["value"]["time"] = event["value"]["time"];
					retEvent["value"]["timeZone"] = event["value"]["timeZone"];
					this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfSuccess"].event = retEvent;

					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfSuccess"]);
					break;
				} else {
					this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfSuccess"]);
				}
				var strWindowinfo = cloudICP.util.callStatusMgr.windowInfos[2147483647];

				cloudICP.util.callStatusMgr.windowInfos[event["value"]["unifiedAccessCode"]] = strWindowinfo;
				var url = cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"];
				var ajaxCfg = {
					"type": "POST",
					"url": url,
					"data": {
						"opt": "join",
						"param": {
							"confId": event["value"]["confInternalId"],
							"fmt": cloudICP.util.callStatusMgr.fmt,
							"video_format": cloudICP.config.cameraInfo.toString(),
							"audio_format": "1",
							"unifiedAccessCode": event["value"]["unifiedAccessCode"],
							"passcode": event["value"]["passcode"],
							"isVideo": event["value"]["isVideo"] == "1" ? "true" : "false",
							"reqId": reqId
						}
					},
					"callback": function (data) {
						cloudICP.util.log(undefined, { "logLevel": "info", "logMsg": "connectToSDKServer: WebSocket message received: joinConf: " + JSON.stringify(data) });
					}
				}
				cloudICP.util.ajax(ajaxCfg);
			} else if (statusValue == "4091") {
				// 创会失败
				var retEvent = {
					"eventName": "OnCreateConfFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confInternalId"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCreateConfFailure"]);
			}
			break;
		case "31":
			if (statusValue == "4090") {
				// 结束会议成功
				var retEvent = {
					"eventName": "OnEndConfSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confId"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnEndConfSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnEndConfSuccess"]);
			} else if (statusValue == "4091") {
				// 结束会议失败
				var retEvent = {
					"eventName": "OnEndConfFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confId"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnEndConfFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnEndConfFailure"]);
			}
			break;
		case "32":
			if (statusValue == "4081") {
				var retEvent = {
					"eventName": "PushServerToken register to AAS fail",
					"rsp": event["statusvalue"],
				};
				this.EVENT_LIST["ResourceNotify"]["OnPushConnectFail"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["ResourceNotify"]["OnPushConnectFail"]);
			} else if (statusValue == "4082") {
				var retEvent = {
					"eventName": "Get PushServerToken fail",
					"rsp": event["statusvalue"],
				};
				this.EVENT_LIST["ResourceNotify"]["OnPushGetTokenFail"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["ResourceNotify"]["OnPushGetTokenFail"]);
			} else if (statusValue == "4083") {
				var retEvent = {
					"eventName": "PushServerToken register to AAS success",
					"rsp": event["statusvalue"],
				};
				this.EVENT_LIST["ResourceNotify"]["OnPushConnectSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["ResourceNotify"]["OnPushConnectSuccess"]);
			}

			break;

		case "34":
			var value = event["value"];
			if (statusValue == "4090") {
				var retEvent = {
					"eventName": "OnQueryConferenceByIdSuccess",
					"rsp": "0",
					"value": {
						"confExternalId": value["confExternalId"],
						"confInternalId": value["confInternalId"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryConferenceByIdSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConferenceByIdSuccess"]);
			} else if (statusValue == "4091") {
				var retEvent = {
					"eventName": "OnQueryConferenceByIdFailure",
					"rsp": event["value"]["rsp"]
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryConferenceByIdFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConferenceByIdFailure"]);
			}
			break;
		case "35":
			var value = event["value"];

			if (value["msgType"] == "ConfMuteMember") {
				if (value["params"] == "mute") {
					if (statusValue == "4090") {
						var retEvent = {
							"eventName": "OnMuteConfMemberSuccess",
							"rsp": "0",
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfMemberSuccess"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfMemberSuccess"]);
					} else if (statusValue == "4091") {
						var retEvent = {
							"eventName": "OnMuteConfMemberFailure",
							"rsp": event["value"]["rsp"],
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfMemberFailure"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfMemberFailure"]);
					}
				} else if (value["params"] == "unmute") {
					if (statusValue == "4090") {
						var retEvent = {
							"eventName": "OnUnmuteConfMemberSuccess",
							"rsp": "0",
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfMemberSuccess"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfMemberSuccess"]);
					} else if (statusValue == "4091") {
						var retEvent = {
							"eventName": "OnUnmuteConfMemberFailure",
							"rsp": event["value"]["rsp"],
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfMemberFailure"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfMemberFailure"]);
					}
				}
			} else if (value["msgType"] == "SetFloor" || value["msgType"] == "ConfFreeMode") {
				var IsSpoken = "false";
				if (value["msgType"] == "SetFloor") {
					IsSpoken = "true"
				}
				if (value["params"] == "isSpoken") {
					if (statusValue == "4090") {
						var retEvent = {
							"eventName": "OnSetSpokenMemberSuccess",
							"rsp": "0",
							"value": {
								"confId": value["confId"],
								"isSpoken": IsSpoken
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnSetSpokenMemberSuccess"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSetSpokenMemberSuccess"]);
					} else if (statusValue == "4091") {
						var retEvent = {
							"eventName": "OnSetSpokenMemberFailure",
							"rsp": event["value"]["rsp"],
							"retMsg": event["value"]["retMsg"],
							"value": {
								"confId": value["confId"],
								"isSpoken": IsSpoken
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnSetSpokenMemberFailure"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSetSpokenMemberFailure"]);
					}
				}
			} else if (value["msgType"] == "ConfMuteConf") {
				if (value["params"] == "mute") {
					if (statusValue == "4090") {
						var retEvent = {
							"eventName": "OnMuteConfSuccess",
							"rsp": "0",
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfSuccess"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfSuccess"]);
					} else if (statusValue == "4091") {
						var retEvent = {
							"eventName": "OnMuteConfFailure",
							"rsp": event["value"]["rsp"],
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfFailure"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnMuteConfFailure"]);
					}
					break;
				} else if (value["params"] == "unmute") {
					if (statusValue == "4090") {
						var retEvent = {
							"eventName": "OnUnmuteConfSuccess",
							"rsp": "0",
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfSuccess"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfSuccess"]);
					} else if (statusValue == "4091") {
						var retEvent = {
							"eventName": "OnUnmuteConfFailure",
							"rsp": event["value"]["rsp"],
							"value": {
								"confId": value["confId"]
							}
						};
						this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfFailure"].event = retEvent;
						sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnmuteConfFailure"]);
					}
					break;
				}
			} else if (value["msgType"] == "ConfBroadcastMixPicture") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnBroadcastMixPictureSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastMixPictureSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastMixPictureSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnBroadcastMixPictureFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastMixPictureFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastMixPictureFailure"]);
				}
			} else if (value["msgType"] == "ConfCancelBroadcastMixPicture") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnCancelBroadcastMixPictureSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastMixPictureSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastMixPictureSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnCancelBroadcastMixPictureFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastMixPictureFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastMixPictureFailure"]);
				}
			} else if (value["msgType"] == "ConfBroadcastPicture") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnBroadcastConfMemberSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastConfMemberSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastConfMemberSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnBroadcastConfMemberFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastConfMemberFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnBroadcastConfMemberFailure"]);
				}
			} else if (value["msgType"] == "ConfCancelBroadcastPicture") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnCancelBroadcastConfMemberSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastConfMemberSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastConfMemberSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnCancelBroadcastConfMemberFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastConfMemberFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCancelBroadcastConfMemberFailure"]);
				}
			} else if (value["msgType"] == "ConfWatchMember") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnWatchConfMemberSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnWatchConfMemberSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnWatchConfMemberSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnWatchConfMemberFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnWatchConfMemberFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnWatchConfMemberFailure"]);
				}
			} else if (value["msgType"] == "ConfWatchMixPicture") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnWatchMixPictureSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnWatchMixPictureSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnWatchMixPictureSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnWatchMixPictureFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
							"member": value["members"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnWatchMixPictureFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnWatchMixPictureFailure"]);
				}
			} else if (value["msgType"] == "ConfQueryConfListByAttendee") {
				if (statusValue == "4090") {
					var confInfos = [];
					var retEvent = {};
					if (!!value["confInfos"]) {
						for (var index = 0; index < value["confInfos"].length; index++) {
							confInfos.push({
								"confId": value["confInfos"][index]["confInternalId"],
								"isVideo": value["confInfos"][index]["isVideo"],
								"passcode": value["confInfos"][index]["passcode"],
								"unifiedAccessCode": value["confInfos"][index]["unifiedAccessCode"],
								"url": value["confInfos"][index]["url"],
							});

							delete value["confInfos"][index].confExternalId;
							var tmp = value["confInfos"][index]["confInternalId"];
							value["confInfos"][index]["confId"] = tmp;
							delete value["confInfos"][index].confInternalId;
						}
						retEvent = {
							"eventName": "OnQueryConfListByAttendeeResult",
							"rsp": "0",
							"value": {
								"confInfos": value["confInfos"],
								"totalNum": value["totalNum"]
							}
						};

					} else {
						retEvent = {
							"eventName": "OnQueryConfListByAttendeeResult",
							"rsp": "0",
							"value": {
								"confInfos": []
							}
						};
					}
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfListByAttendeeResult"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfListByAttendeeResult"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnQueryConfListByAttendeeResult",
						"rsp": "-1",
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfListByAttendeeResult"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfListByAttendeeResult"]);
				}
			} else if (value["msgType"] == "ConfAddMember") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnAddConfMembersSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnAddConfMembersSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnAddConfMembersSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnAddConfMembersFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnAddConfMembersFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnAddConfMembersFailure"]);
				}
			} else if (value["msgType"] == "SetChairman") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfSetChairmanSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
							"chairman": value["chairman"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfSetChairmanSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfSetChairmanSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfSetChairmanFailure",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
						"value": {
							"confId": value["confId"],
							"chairman": value["chairman"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfSetChairmanFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfSetChairmanFailure"]);
				}
			} else if (value["msgType"] == "AddressBook") {
				if (statusValue == "4090" && value["pageCount"] != 0) {
					var retEvent = {
						"eventName": "OnQueryVDCAddressBookSuccess",
						"rsp": "0",
						"userCount": value["userCount"],
						"pageCount": value["pageCount"],
						"totalPages": value["TotalPages"],
						"totalElements": value["TotalElements"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookSuccess"]);
				}
				else if (statusValue == "4090" && value["pageCount"] == 0) {
					var retEvent = {
						"eventName": "OnQueryVDCAddressBookSuccess",
						"rsp": "0",
						"userCount": value["userCount"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookSuccess"]);
				}
				if (statusValue == "4091" && value["pageCount"] != 0) {
					var retEvent = {
						"eventName": "OnQueryVDCAddressBookFailure",
						"rsp": event["value"]["rsp"],
						"userCount": value["userCount"],
						"pageCount": value["pageCount"],
						"retMsg": event["value"]["retMsg"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookFailure"]);
				}
				else if (statusValue == "4091" && value["pageCount"] == 0) {
					var retEvent = {
						"eventName": "OnQueryVDCAddressBookFailure",
						"rsp": event["value"]["rsp"],
						"userCount": value["userCount"],
						"pageCount": value["pageCount"],
						"retMsg": event["value"]["retMsg"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryVDCAddressBookFailure"]);
				}
			} else if (value["msgType"] == "queryConferenceList") {
				if (statusValue == "4090" && value["totalNum"] != 0) {
					var retEvent = {
						"eventName": "OnRecvConfListNotifySuccess",
						"rsp": event["value"]["rsp"],
						"totalNum": value["totalNum"],
						"value": {
							"list": value["conferences"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifySuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifySuccess"]);
				} else if (statusValue == "4090" && value["totalNum"] == 0) {
					var retEvent = {
						"eventName": "OnRecvConfListNotifySuccess",
						"rsp": event["value"]["rsp"],
						"totalNum": "0",
						"value": {
							"list": ""
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifySuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifySuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnRecvConfListNotifyFailure",
						"rsp": event["value"]["rsp"],
						"totalNum": "0",
						"retMsg": event["value"]["retMsg"],
						"value": {
							"list": ""
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifyFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvConfListNotifyFailure"]);
				}
			} else if (value["msgType"] == "queryConferenceInfo") {
				if (statusValue == "4090" && value["totalNum"] != 0) {
					var retEvent = {
						"eventName": "OnRecvQueryConfInfoNotifySuccess",
						"rsp": event["value"]["rsp"],
						"totalNum": value["totalNum"],
						"value": {
							"list": value["conferences"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifySuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifySuccess"]);
				} else if (statusValue == "4090" && value["totalNum"] == 0) {
					var retEvent = {
						"eventName": "OnRecvQueryConfInfoNotifySuccess",
						"rsp": event["value"]["rsp"],
						"totalNum": "0",
						"value": {
							"list": ""
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifySuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifySuccess"]);
				} else {
					var retEvent = {
						"eventName": "OnRecvQueryConfInfoNotifyFailure",
						"rsp": event["value"]["rsp"],
						"totalNum": "0",
						"retMsg": event["value"]["retMsg"],
						"value": {
							"list": ""
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifyFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnRecvQueryConfInfoNotifyFailure"]);
				}
			} else if (value["msgType"] == "queryaddressbook") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnQueryConfereeAddressBookSuccess",
						"rsp": "0",
						"userCount": value["userCount"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookSuccess"]);
				}
				if (statusValue == "4091" && value["userCount"] != 0) {
					var retEvent = {
						"eventName": "OnQueryConfereeAddressBookFailure",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
						"userCount": value["userCount"],
						"value": {
							"list": value["list"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookFailure"]);
				} else if (statusValue == "4091" && value["userCount"] == 0) {
					var retEvent = {
						"eventName": "OnQueryConfereeAddressBookFailure",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfereeAddressBookFailure"]);
				}
			} else if (value["msgType"] == "queryCasConfInfos") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnQueryCasConfInfosSuccess",
						"rsp": "0",
						"value": {
							"name": value["Content"]["name"],
							"isWeLink": value["Content"]["isWeLink"],
							"confCasId": value["Content"]["confCasId"],
							"childConf": value["Content"]["childConf"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryCasConfInfosSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryCasConfInfosSuccess"]);
				}
				if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnQueryCasConfInfosFailure",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryCasConfInfosFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryCasConfInfosFailure"]);
				}
			} else if (value["msgType"] == "queryOrgTree") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnQueryOrgTreeSuccess",
						"rsp": "0",
						"value": event["value"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryOrgTreeSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryOrgTreeSuccess"]);
				}
				if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnQueryOrgTreeFail",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryOrgTreeFail"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryOrgTreeFail"]);
				}
			} else if (value["msgType"] == "queryAreaOrgInfo") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnQueryAreaOrgInfoSuccess",
						"rsp": "0",
						"value": event["value"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryAreaOrgInfoSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryAreaOrgInfoSuccess"]);
				}
				if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnQueryAreaOrgInfoFail",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
						"value": event["value"]
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryAreaOrgInfoFail"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryAreaOrgInfoFail"]);
				}
			} else if (value["msgType"] == "queryConfURL") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnQueryConfURLSuccess",
						"rsp": "0",
						"value": event["value"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfURLSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfURLSuccess"]);
				}
				if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnQueryConfURLFailure",
						"rsp": event["value"]["rsp"],
						"retMsg": event["value"]["retMsg"],
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfURLFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfURLFailure"]);
				}
			}

			break;
		case "36":
			var retEvent = {
				"eventName": "OnQueryVWallDisplayMatrixInfoResult",
				"rsp": "0",
				"value": event["value"]
			};
			this.EVENT_LIST["PhoneConfNotify"]["OnQueryVWallDisplayMatrixInfoResult"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryVWallDisplayMatrixInfoResult"]);
			break;
		case "37":
			if (statusValue == "4090") {
				// 上墙成功
				var retEvent = {
					"eventName": "OnStartConfUploadWallSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confid"],
						"number": event["value"]["number"],
						"layerInfo": event["value"]["layerInfo"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnStartConfUploadWallSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnStartConfUploadWallSuccess"]);
			} else if (statusValue == "4091") {
				// 上墙失败
				var retEvent = {
					"eventName": "OnStartConfUploadWallFailure",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnStartConfUploadWallFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnStartConfUploadWallFailure"]);
			}
			break;
		case "38":
			if (statusValue == "4090") {
				// 停止上墙成功
				var retEvent = {
					"eventName": "OnStopConfUploadWallSuccess",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnStopConfUploadWallSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnStopConfUploadWallSuccess"]);
			} else if (statusValue == "4091") {
				// 停止上墙失败
				var retEvent = {
					"eventName": "OnStopConfUploadWallFailure",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnStopConfUploadWallFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnStopConfUploadWallFailure"]);
			}
			break;
		case "39":
			// 当广播多画面的时候，smc传回的braodcast参数为"(%CP)"，需要改成"mix"
			if (event["value"]["confStatus"]["broadcast"] == "(%CP)") {
				event["value"]["confStatus"]["broadcast"] = "mix";
			}

			cloudICP.util.callStatusMgr.updateConfInfo(event);

			event["value"]["confStatus"]["confName"] = event["value"]["confStatus"]["name"];
			delete event["value"]["confStatus"]["name"];

			// DTS2023060112941 判断如果会议主席不是自己的话，删除 windowInfos[2147483647] 这个字段，如果会议主席切换到自己，将windowInfos[2147483647]赋值
			if (event["value"]["confStatus"]["chair"] && cloudICP.userInfo["isdn"] == event["value"]["confStatus"]["chair"]) {
				if (undefined == cloudICP.util.callStatusMgr.windowInfos[2147483647]) {
					cloudICP.util.callStatusMgr.windowInfos[2147483647] = "1";  // 此处的1是任意值，不存在任何意义
				}
			} else {
				if (undefined != cloudICP.util.callStatusMgr.windowInfos[2147483647]) {
					delete cloudICP.util.callStatusMgr.windowInfos[2147483647];
				}
			}
			// 成员信息推送
			var retEvent = {
				"eventName": "OnConfStatusNotify",
				"rsp": "0",
				"value": event["value"]
			};
			this.EVENT_LIST["PhoneConfNotify"]["OnConfStatusNotify"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfStatusNotify"]);
			break;
		case "40":
			if (statusValue == "4090") {
				// 订阅会议成功
				var retEvent = {
					"eventName": "OnQueryConfWallInfoResult",
					"rsp": "0",
					"value": event["value"]
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfWallInfoResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfWallInfoResult"]);
			} else if (statusValue == "4091") {
				// 订阅会议失败
				var retEvent = {
					"eventName": "OnQueryConfWallInfoResult",
					"rsp": "-1",
					"value": ""
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfWallInfoResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryConfWallInfoResult"]);
			}
			break;
		case "41":
			if (statusValue == "4090") {
				// 订阅会议成功
				var retEvent = {
					"eventName": "OnSubscribeConfSuccess",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfSuccess"]);
			} else if (statusValue == "4091") {
				// 订阅会议失败
				var retEvent = {
					"eventName": "OnSubscribeConfFailure",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
			}
			break;
		case "42":
			if (statusValue == "4090") {
				// 去订阅会议成功
				var retEvent = {
					"eventName": "OnUnsubscribeConfSuccess",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfSuccess"]);
			} else if (statusValue == "4091") {
				// 去订阅会议失败
				var retEvent = {
					"eventName": "OnUnsubscribeConfFailure",
					"rsp": "0",
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
			}
			break;
		case "43":
			if (statusValue == "4090") {
				// 订阅会议成功
				var retEvent = {
					"eventName": "OnHangupConfMemberSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					},
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnHangupConfMemberSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnHangupConfMemberSuccess"]);
			} else if (statusValue == "4091") {
				// 订阅会议失败
				var retEvent = {
					"eventName": "OnHangupConfMemberFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					},
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnHangupConfMemberFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnHangupConfMemberFailure"]);
			}
			break;
		case "44":
			if (statusValue == "4090") {
				// 重呼成员成功
				var retEvent = {
					"eventName": "OnCallConfMemberSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					},
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnCallConfMemberSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCallConfMemberSuccess"]);
			} else if (statusValue == "4091") {
				// 重呼成员失败
				var retEvent = {
					"eventName": "OnCallConfMemberFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					},
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnCallConfMemberFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnCallConfMemberFailure"]);
			}
			break;
		case "45":
			if (statusValue == "4090") {
				var retEvent = {
					"eventName": "OnQueryRecordURLByConfIDResult",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confInternalId"],
						"url": event["value"]["url"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryRecordURLByConfIDResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryRecordURLByConfIDResult"]);
			} else if (statusValue == "4091") {
				var retEvent = {
					"eventName": "OnQueryRecordURLByConfIDResult",
					"rsp": "-1",
					"value": {
						"confId": "",
						"url": ""
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryRecordURLByConfIDResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryRecordURLByConfIDResult"]);
			}
			break;
		case "46":
			if (statusValue == "4090") {
				var retEvent = {
					"eventName": "OnDelConfMembersSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnDelConfMembersSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnDelConfMembersSuccess"]);
			} else if (statusValue == "4091") {
				var retEvent = {
					"eventName": "OnDelConfMembersFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confId"],
						"member": event["value"]["members"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnDelConfMembersFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnDelConfMembersFailure"]);
			}
			break;
		case "47":
			if (statusValue == "4090") {
				// 查询多画面成功
				var retEvent = {
					"eventName": "OnQueryContinuousPresenceInfoResult",
					"rsp": "0",
					"value": event["value"]
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryContinuousPresenceInfoResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryContinuousPresenceInfoResult"]);
			} else if (statusValue == "4091") {
				// 查询多画面失败
				var retEvent = {
					"eventName": "OnQueryContinuousPresenceInfoResult",
					"rsp": "-1",
					"value": ""
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnQueryContinuousPresenceInfoResult"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnQueryContinuousPresenceInfoResult"]);
			}
			break;
		case "48": {
			var retEvent = {
				"eventName": "OnApplyFloor",
				"value": event["value"]
			};
			this.EVENT_LIST["PhoneConfNotify"]["OnApplyFloor"].event = retEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnApplyFloor"]);
		}
			break;
		case "50":
			if (statusValue == "4092") {
				var retEvent = {
					"eventName": "ResultOfMappingBetweenIsdn2Gbid",
					"value": event["value"]
				};
				this.EVENT_LIST["ResourceNotify"]["ResultOfMappingBetweenIsdn2Gbid"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["ResourceNotify"]["ResultOfMappingBetweenIsdn2Gbid"]);
			}
			break;
		case "51":
			if (statusValue == "4090") {
				var retEvent = {
					"eventName": "OnConfProlongTimeSuccess",
					"value": event["value"]
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnConfProlongTimeSuccess"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfProlongTimeSuccess"]);
			} else if (statusValue == "4091") {
				var retEvent = {
					"eventName": "OnConfProlongTimeFailure",
					"value": event["value"]
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnConfProlongTimeFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfProlongTimeFailure"]);
			}
			break;
		case "52":
			var value = event["value"];
			if (value["params"] == "lock") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfLockVideoSourceSuccess",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfLockVideoSourceSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfLockVideoSourceSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfLockVideoSourceFailure",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfLockVideoSourceFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfLockVideoSourceFailure"]);
				}
			} else if (value["params"] == "unlock") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfUnLockVideoSourceSuccess",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockVideoSourceSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockVideoSourceSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfUnLockVideoSourceFailure",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockVideoSourceFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockVideoSourceFailure"]);
				}
			}
			break;
		case "53":
			var value = event["value"];
			if (value["params"] == "lock") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfLockConfSuccess",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfLockConfSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfLockConfSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfLockConfFailure",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfLockConfFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfLockConfFailure"]);
				}
			} else if (value["params"] == "unlock") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfUnLockConfSuccess",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockConfSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockConfSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfUnLockConfFailure",
						"rsp": value["rsp"],
						"value": {
							"confId": value["confId"]
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockConfFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfUnLockConfFailure"]);
				}
			}
			break;
		case "55":
			if (statusValue == "4090") {
				// 修改会议成功
				var retEvent = {
					"eventName": "OnModifyConfSuccess",
					"rsp": "0",
					"value": {
						"confId": event["value"]["confInternalId"],
						"passcode": event["value"]["passcode"],
						"unifiedAccessCode": event["value"]["unifiedAccessCode"],
						"isVideo": event["value"]["isVideo"]
					}
				};

				if (undefined != event["value"]["time"] && undefined != event["value"]["timeZone"]) {
					retEvent["value"]["time"] = event["value"]["time"];
					retEvent["value"]["timeZone"] = event["value"]["timeZone"];
					this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfSuccess"]);
				} else {
					this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfSuccess"]);
				}
			} else if (statusValue == "4091") {
				// 修改会议失败
				var retEvent = {
					"eventName": "OnModifyConfFailure",
					"rsp": event["value"]["rsp"],
					"value": {
						"confId": event["value"]["confInternalId"]
					}
				};
				this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfFailure"].event = retEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnModifyConfFailure"]);
			}
			break;
		case "56":
			var value = event["value"];
			if (value["msgType"] == "setTextTips") {
				if (statusValue == "4090") {
					var retEvent = {
						"eventName": "OnConfTextTipsSuccess",
						"rsp": "0",
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfTextTipsSuccess"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfTextTipsSuccess"]);
				} else if (statusValue == "4091") {
					var retEvent = {
						"eventName": "OnConfTextTipsFailure",
						"rsp": event["value"]["rsp"],
						"value": {
							"confId": value["confId"],
						}
					};
					this.EVENT_LIST["PhoneConfNotify"]["OnConfTextTipsFailure"].event = retEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfTextTipsFailure"]);
				}
			}
			break;
		default:
			break;
	}

	if (undefined != event["rid"]) {
		delete event.rid;
	}

	if ("4025" == event["statusvalue"] && "21" == event["statustype"]) {
		//动态组创建失败
		var cause = "";
		if (event["value"]) {
			cause = event["value"]["cause"];
		}
		var retEvent = {
			"eventName": "OnDynamicGroupOptFailed",
			"grpid": event["value"]["attaching"],
			"rsp": cause
		};
		this.EVENT_LIST["GroupNotify"]["OnDynamicGroupOptFailed"].event = retEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnDynamicGroupOptFailed"]);
		return;
	} else if (undefined != event["list"]) {
		for (var index = 0; index < event["list"].length; index++) {
			event["list"][index]["peerid"] = "";
		}
		var retEvent = {
			"eventName": "OnUserStatusNotify",
			"list": event["list"]
		}
		this.EVENT_LIST["VoiceNotify"]["OnUserStatusNotify"].event = retEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnUserStatusNotify"]);
	}

	if (event["statustype"] == "3") {
		var retEvent = {
			"eventName": "OnGroupCallStatusNotify",
			"rsp": event["statusvalue"],
			"value": {
				"grpid": event["isdn"],
				"name": event["value"]["name"],
				"speaker": event["value"]["speaker"]
			}
		}


		if (event["value"]["speaker"] == cloudICP.userInfo["isdn"]) {
			cloudICP.dispatch.group.isCurrentPtt = {
				"grpid": event["isdn"],
				"isPtt": true
			};
		} else {
			if (cloudICP.dispatch.group.isCurrentPtt["grpid"] == event["isdn"]) {
				cloudICP.dispatch.group.isCurrentPtt = {
					"grpid": event["isdn"],
					"isPtt": false
				};
			}
		}
		this.EVENT_LIST["GroupCallNotify"]["OnGroupCallStatusNotify"].event = retEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupCallNotify"]["OnGroupCallStatusNotify"]);
	}
}

/**
 * 群组管理
 */
ICPSDK_Dispatch_Event.prototype.delCommonNotify = function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var mo = event["mo"];
	if (undefined == mo) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delCommonNotify: mo is undefined."
		});
		return;
	}
	var opt = event["opt"];
	if (undefined == opt) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delCommonNotify: opt is undefined."
		});
		return;
	}
	var value = event["value"];
	if (undefined != value && undefined != value["servermode"]) {
		delete value.servermode;
	}

	if (undefined != value["vpnid"]) {
		delete value["vpnid"];
	}

	if (mo == "3") {

		var newEvent = {
			"eventName": "OnTalkingGroupStatusChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnTalkingGroupStatusChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnTalkingGroupStatusChange"]);
	} else if (mo == "29") {
		//派接组的新建和删除
		if (undefined == value) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "delCommonNotify: value is undefined."
			});
			return;
		}

		if (undefined != value["vpnid"]) {
			delete value["vpnid"];
		}

		var newEvent = {
			"eventName": "OnPatchGroupStatusChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnPatchGroupStatusChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnPatchGroupStatusChange"]);
	} else if (mo == "7") {
		//动态组的成员的新增和删除
		if (undefined == value) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "delCommonNotify: value is undefined."
			});
			return;
		}

		// var newEvent = {
		//     "eventName": "OnTalkingGroupMemberChange",
		//     "opt": opt,
		//     "groupinfo": value
		// }
		// this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"](newEvent);
		//	sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"]);
	} else if (mo == "30") {
		//派接组的成员的新增和删除
		if (undefined == value) {
			cloudICP.util.log(tabPageId, {
				"logLevel": "error",
				"logMsg": "delCommonNotify: value is undefined."
			});
			return;
		}

		var newEvent = {
			"eventName": "OnPatchGroupMemberChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnPatchGroupMemberChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnPatchGroupMemberChange"]);
	} else if (mo == "6") {
		//群组成员配置更新
		var newEvent = {
			"eventName": "OnTalkingGroupMemberChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"]);
	} else if (mo == "5") {
		//群组终端用户配置更新
		var newEvent = {
			"eventName": "OnTalkingGroupMemberChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnTalkingGroupMemberChange"]);
	} else if (mo == "67") {
		var newEvent = {
			"eventName": "OnExternalAddressBookChange",
			"opt": opt,
			"groupinfo": value
		}
		this.EVENT_LIST["GroupNotify"]["OnExternalAddressBookChange"].event = newEvent;
		sendEvent2Page(reqId, this.EVENT_LIST["GroupNotify"]["OnExternalAddressBookChange"]);
	}
}

/**
 * 语音事件通知
 */
ICPSDK_Dispatch_Event.prototype.delVoiceNotify = async function (event) {
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }
	var tabPageId = reqId;
	var rsp = event["rsp"];
	if (undefined == rsp) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delVoiceNotify: rsp is undefined."
		});
		return;
	}
	var value = event["value"];
	if (undefined == value) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delVoiceNotify: value is undefined."
		});
		return;
	}

	// ===== [新增] 提取 E2EE 加密信息 =====
	var callId = value["cid"] || "0";
	var encryptType = value["encryptType"] || "";
	var mikey = value["mikey"] || "";
	// 回落：若本事件未携带加密信息，则从已保存的呼叫会话读取
	// （被叫入呼场景：mikey 来自 INVITE SDP，在 case "2003" 入呼时 saveCallEncryptInfo('in') 落库）
	if (!encryptType || !mikey) {
		var savedEncCall = cloudICP.util.callStatusMgr.allCalls[callId];
		if (savedEncCall) {
			if (!encryptType) encryptType = savedEncCall.encryptType || "";
			if (!mikey) mikey = savedEncCall.mikey || "";
		}
	}
	var isEncrypt = (encryptType === "E2EE" && mikey !== "");

	if (isEncrypt) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "info",
			"logMsg": "delVoiceNotify: encryptType=E2EE, cid=" + callId
		});
	}
	// ===== E2EE 加密信息提取结束 =====

	// 建立音频媒体通道
	if (value["local"] != undefined && value["server"] != value["local"] != undefined &&
		"0.0.0.0,0" && value["server"] != "0.0.0.0,0") {
		let localArr = value["local"].split(",");
		let serverArr = value["server"].split(",");

		var user = cloudICP.userInfo["isdn"];
		var peerUser = value["callee"];
		if (user == peerUser) {
			peerUser = value["caller"];
		}

		var callNumber;
		if (event["value"]["callee"] != cloudICP.userInfo["isdn"]) {
			callNumber = event["value"]["callee"]
		} else {
			callNumber = event["value"]["caller"];
		}

		if (-1 == cloudICP.config["mode"].indexOf("explore")) {
			cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);
			var paramForAudio =
				"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}}".format(
					parseInt(value["cid"])
				)
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(paramForAudio, true);
		}

		var param;
		var callStatusMgr = cloudICP.util.callStatusMgr;
		var audioFile = callStatusMgr.getBroadcastFile(peerUser);
		var audioBase64 = callStatusMgr.getBroadcastBase64(peerUser);
		if (audioFile) {
			if (-1 == cloudICP.config["mode"].indexOf("explore")) {
				var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
					parseInt(value["cid"]), reqId
				);
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
				var param =
					"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"user\":\"{8}\", \"peerUser\":\"{9}\", \"audioFile\": \"{10}\"}}, \"reqId\": \"{11}\"}"
						.format(
							parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[1],
							parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(callNumber), user, peerUser,
							audioFile, reqId
						)
			}
			callStatusMgr.deleteBroadcastFile(peerUser);
		} else if (audioBase64) {
			if (-1 == cloudICP.config["mode"].indexOf("explore")) {
				var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}}".format(
					parseInt(value["cid"])
				);
	
				cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
				var param = "{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"user\":\"{8}\", \"peerUser\":\"{9}\", \"audioBase64\": \"{10}\"}}}".format(
					parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[1], parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(callNumber), user, peerUser, audioBase64
				)
			}
			callStatusMgr.deleteBroadcastBase64(peerUser);
		} else {
			var param =
				"{\"description\":\"msp_create_audio_channel\", \"cmd\": 65537, \"param\":{\"resID\":{0}, \"mediaInfo\":{\"localIP\":\"{1}\", \"localPort\":{2}, \"remoteIP\":\"{3}\",\"remotePort\":{4}, \"playload\":{5}, \"ssrc\":{6}, \"user\":\"{8}\", \"peerUser\":\"{9}\"}}, \"reqId\": \"{10}\"}"
					.format(
						parseInt(value["cid"]), cloudICP.config.localIP, localArr[1], serverArr[0], serverArr[1],
						parseInt(value["audio"]), parseInt(value["audio_ssrc"]), parseInt(callNumber), user, peerUser, reqId
					)
		}

		// ===== [新增] 注入 E2EE 加密参数到 msp_create_audio_channel =====
		// 门控：仅在 KMC 会话已建立时才注入加密参数。被叫场景下，2002 响铃阶段尚未接听、
		// answer() 的 createSession(0x10084) 尚未执行，_currentKmcSessionId 为空，此时建立的
		// 媒体通道不应携带加密参数；待用户接听、answer 完成 createSession 后重建媒体通道时，
		// _currentKmcSessionId 已就绪，才注入 encType/kmcSessionId，避免"声明 encType=2 却无
		// kmcSessionId"的半加密错误状态（MSP 侧只有 encType==2 才读 kmcSessionId，缺则取不到密钥）。
		var kmcSessionReady = cloudICP.kmcClient && cloudICP.kmcClient.kmcInited &&
			cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined;
		if ((isEncrypt || encryptType) && kmcSessionReady) {
			try {
				var paramObj = JSON.parse(param);
				// C++ 侧 msp_service_media.cpp 从 param["mediaInfo"] 读取加密参数，
				// 且只有 encType == ENCRYPTION_GETKEY_FROMKMC(2) 时才会读取 kmcSessionId
				if (!paramObj.param.mediaInfo) paramObj.param.mediaInfo = {};
				paramObj.param.mediaInfo.isEncrypt = isEncrypt;
				if (isEncrypt) {
					paramObj.param.mediaInfo.encType = 2; // ENCRYPTION_GETKEY_FROMKMC
					// 注入 kmcSessionId（取自行云 CloudICP 上下文，在 dial()/answer() 时由 createSession 返回并保存）
					var kmcSid = cloudICP["_currentKmcSessionId"];
					if (kmcSid !== null && kmcSid !== undefined) {
						paramObj.param.mediaInfo.kmcSessionId = kmcSid;
					}
				}

				param = JSON.stringify(paramObj);
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": "delVoiceNotify: encrypt params injected for cid=" + callId
				});
			} catch (e) {
				cloudICP.util.log(tabPageId, {
					"logLevel": "error",
					"logMsg": "delVoiceNotify: failed to inject encrypt params: " + e.message
				});
			}
		} else {
			// ===== 主叫"回落明文"：收到 BCC 200 OK 未携带加密标识 =====
			// 区分两种"无标识"场景，勿混淆：
			//  - 主叫（呼出，value["caller"]==自身isdn）：收到 BCC 200 OK 无标识 → 明文降级，释放 dial 阶段已建的 KMC 会话。
			//  - 被叫（入呼）：其 200 OK（SDK→BCC）本就不带标识（设计如此，复用 INVITE mikey），
			//    被叫 connect 缺标识时由上方"回落读 allCalls[cid]"补 mikey → 仍 E2EE，不在此释放。
			if (value["caller"] == cloudICP.userInfo["isdn"]) {
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited &&
					cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var fallbackKmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(fallbackKmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
				}
				cloudICP.util.log(tabPageId, {
					"logLevel": "info",
					"logMsg": "delVoiceNotify: 主叫回落明文，释放 KMC 会话, cid=" + callId
				});
			}
		}
		// ===== 加密参数注入结束 =====

		if (-1 == cloudICP.config["mode"].indexOf("explore")) {
			cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
		}
	}

	var to;
	if (undefined != value["to"]) {
		if ("" != value["to"]) {
			to = value["to"];
		} else if (undefined != value["callee"]) {
			to = value["callee"];
		}
		delete value.to;
	} else {
		to = value["callee"];
	}

	var from;
	if (undefined != value["from"] && value["from"] != "" && value["caller"] != value["from"]) {
		from = value["from"];
	} else {
		from = value["caller"];
	}

	if (undefined != value["from"]) {
		delete value.from;
	}

	var local = value["local"];
	// if (undefined != local) {
	// 	delete value.local;
	// }

	var server = value["server"];
	// if (undefined != server) {
	// 	delete value.server;
	// }

	var sipcode = value["sipcode"];
	if (undefined != sipcode) {
		delete value.sipcode;
	}

	var targeter = value["targeter"];
	if (undefined != targeter) {
		delete value.targeter;
	}

	var transfer = value["transfer"];
	if (undefined != transfer) {
		delete value.transfer;
	}

	var inserter = value["inserter"];
	if (undefined != inserter) {
		delete value.inserter;
	}
	
	var audio = value["audio"];
	var audio_ssrc = value["audio_ssrc"];
	if (-1 == cloudICP.config["mode"].indexOf("explore")) {
		if (undefined != audio) {
			delete value.audio;
		}
		if (undefined != audio_ssrc) {
			delete value.audio_ssrc;
		}
	}

	var discreet_listenee = value["discreetListenee"];
	if (undefined != discreet_listenee) {
		delete value.discreetListenee;
	}

	var sub_type = value["sub_type"];
	if (undefined != sub_type) {
		delete value.sub_type;
	}

	var confInfo = value["confInfo"];
	if (undefined != confInfo) {
		delete value.confInfo;
	}

	var listentype = value["listentype"];
	if (undefined != confInfo) {
		delete value.listentype;
	}

	var newEvent = {
		"eventName": "",
		"rsp": rsp,
		"value": value
	}
    newEvent.extendParam = {};

	var caller = value["caller"];
	if (caller == cloudICP.userInfo["isdn"]) {
		//表示呼出
		switch (rsp) {
			case "2003":
				// ===== [新增] 保存加密信息到呼叫会话 =====
				// 2003 是语音呼出方收到的第一个通知，保存加密信息（allCalls[cid] 尚未创建）
				cloudICP.util.callStatusMgr.saveCallEncryptInfo(callId, cloudICP.util.callStatusMgr.VOICE, encryptType, mikey, value["caller"], value["callee"], 'out');

			// ===== [新增] 加密回落检测 =====
			if (!isEncrypt && !encryptType) {
				var encCallSession = cloudICP.util.callStatusMgr.allCalls[callId];
				if (encCallSession && encCallSession.encryptType === "E2EE") {
					cloudICP.util.log(tabPageId, {
						"logLevel": "warn",
						"logMsg": "delVoiceNotify: 加密回落 - 被叫不支持加密，降级为非加密通话, cid=" + callId
					});
					encCallSession.encryptType = "";
					encCallSession.mikey = null;

					// 释放主叫端已创建的 KMC 会话（createSession 成功但 getMikey/信令不支持加密）
					if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
						var fallbackKmcSid = cloudICP["_currentKmcSessionId"];
						cloudICP.kmcClient.releaseSession(fallbackKmcSid).catch(function() {});
						cloudICP["_currentKmcSessionId"] = null;
					}
				}
			}
			// ===== 加密回落检测结束 =====
			console.log(cloudICP.config)
			// 停止振铃音
			if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 停止振铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				value["callee"] = to;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					var iAudioSourceType = 'mic';	//iAudioSourceType标识语音业务音频源类别 0 - 音频源为:麦克风（一般语音业务）; 1 - 音频源为:wav文件（PSTN/PLMN语音广播）; 2 - 音频源为:amr格式base64字符串（PSTN/PLMN语音广播）
					var audioSourceContent = null;
					if (null != audioFile) {
						iAudioSourceType = 'file.wav';
						audioSourceContent = audioFile;
					} else if (null != audioBase64) {
						iAudioSourceType = 'amr.base64';
						audioSourceContent = audioBase64;
					}
					var callStatusMgr = cloudICP.util.callStatusMgr;
					var call = callStatusMgr.allCalls[event["value"]["cid"]];
					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let VideoCapture = null;
						let MspPlayer = null;

						VideoCapture = new window.VideoCapture({
							// 设置语言为中文
							lang: 'zh',
            				showToast:false,
							// 设置数据格式（可选 YUV 或 H264）
							dataFormat: 'YUV',
							audioSourceType: iAudioSourceType,
							audioSourceContent: audioSourceContent,
							audioOutputFormat: Number(value["audio"]),
							ssrcAudio: value["audio_ssrc"],
							debugH264AndPcm: {
								debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
								downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
								rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
							},
							// 处理错误
							onError: (message, error) => {
								console.error('采集错误:', message, error);
							},
							// 处理成功
							onSuccess: message => {
								console.log('操作成功:', message);
								if (sessionStorage.getItem('isLog')) {
									VideoCapture.setWasmLog(101, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
									VideoCapture.setWasmLog(102, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
								}
							},
							// 处理媒体数据
							onData: videoData => {
								//   判断连接是否建立，建立的话发送rtp
								if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
									_mediaWssMap.get(value["cid"])["connect"].send(videoData);
								}
							},
							preview: false,
							renderConverterYUV: false,
							microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
						});
						bindCaptureSendGate(VideoCapture, value["cid"]);
						// 初始化并开始采集
						await VideoCapture.init({
							video: false,
							audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
								sampleRate: 8000,
								channels: 1
							} : false),
							videoConstraints: {
								width: { ideal: cloudICP.dispatch.device.width || 1280 },
								height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
								frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
							},
							facingMode: 'user' // 使用前置摄像头
						});

						VideoCapture.start();

						// 初始化 MspPlayer
						MspPlayer = new window.MspPlayer({
							// containerBox: videoDomObj.remoteVideoDiv,
							showControls: false, // 传入参数决定是否显示播放控制栏
							audioSourceType: iAudioSourceType,
							rtpConfig: { cid: value["cid"] },
							videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
							playerDebug: {
								isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false,
							},
							playerConfig: {
								audioConfig: {
									inputCodec: 'Int16',
									channels: 1,
									sampleRate: 8000,
									flushTime: 20,
									audioVolume: 0.5,
									deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
								},
								playConfig: {
									decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
									systemType : cloudICP.config.systemType,
								},
								mediaMode: {
									video: false,
									audio: true
								}
							}
						});

						const wssObj = {
							"cid": value["cid"],
							"connect": _mediaSDKServerWs,
							"player": MspPlayer,
							"capture": VideoCapture,
							"type": "audio",
						};
						_mediaWssMap.set(value["cid"], wssObj);
						return MspPlayer;
					}

					// 建立音视频连接，并发送首包
					if (!_mediaWssMap.has(value["cid"])) cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audio", hanndleData);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					// 停止振铃声
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});


					var iAudioSourceType = 'mic';	//iAudioSourceType标识语音业务音频源类别 0 - 音频源为:麦克风（一般语音业务）; 1 - 音频源为:wav文件（PSTN/PLMN语音广播）; 2 - 音频源为:amr格式base64字符串（PSTN/PLMN语音广播）
					var audioSourceContent = null;
					if (null != audioFile) {
						iAudioSourceType = 'file.wav';
						audioSourceContent = audioFile;
					} else if (null != audioBase64) {
						iAudioSourceType = 'amr.base64';
						audioSourceContent = audioBase64;
					}
					// 建立音视频连接，并发送首包
					value.rsp = 2003;
					value.websocketType = "audio";
					value.iAudioSourceType = iAudioSourceType;
					value.audioSourceContent = audioSourceContent;
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});	
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;

				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call) call.tabPageId = reqId;
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.CONNECTING, event);

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfConnect";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);

					var ajaxCfg = {
						"type": "POST",
						"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
						"data": {
							"opt": "sub",
							"reqId": reqId,
							"confId": call["confId"]
						},
						"callback": function (data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnSubscribeConfFailure",
									"rsp": data["rsp"],
								}
								this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
								sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
							} else {
								cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
							}
						}
					}
					cloudICP.util.ajax(ajaxCfg);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event);

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				} else if (call && call.callType == callStatusMgr.AMBIENCE) {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.CONNECTING, event);

					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.CONNECTING, event);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "out";
				newEvent["value"]["fmt"] = "";
				newEvent["value"]["ptz"] = "";
				newEvent["value"]["mute"] = "";
				newEvent["eventName"] = "OnCallConnect";
				this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
				break;
			case "2005":
				value["callee"] = to;
				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.NEW, event, confInfo);
					break;
				}

				if (sub_type && sub_type == "1") {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.NEW, event);
					newEvent["value"]["calltype"] = "halfdial";
				} else if (listentype && listentype == "1") {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.NEW, event);
					newEvent["value"]["calltype"] = "ambience";
				} else {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.NEW, event);
					newEvent["value"]["calltype"] = "voice";
				}

				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnDialOutProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutProceeding"]);
				break;
			case "2006":
				// 播放回铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 播放回铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				value["callee"] = to;
				var param =
					"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":1, \"delay\":0, \"duration\": 0, \"playcount\":0}, \"reqId\": \"{1}\"}"
						.format(
							parseInt(value["cid"]), reqId
						);

				if (local == "0.0.0.0,0" || server == "0.0.0.0,0" || value["local"] == null) {
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: 'ringback' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutRinging")) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE,value:{ cid: value["cid"], stoneType: 'ringback' }});
						}
					} else {
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call) call.tabPageId = reqId;
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RINGING, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfDialOutRinging";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfDialOutRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfDialOutRinging"]);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RINGING, event);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialOutRinging";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"]);
					break;
				} else if (call && call.callType == callStatusMgr.AMBIENCE) {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.RINGING, event);

					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialOutRinging";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RINGING, event);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnDialOutRinging";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutRinging"]);
				break;
			case "2009":
				value["callee"] = to;
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);

				// 释放 KMC 加密会话（若存在）；无论 KMC 是否就绪，业务释放后都清空会话标识，避免残留
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
				}

				// 停止振铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 停止振铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: value["cid"]});
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				} else if (call && call.callType == callStatusMgr.AMBIENCE) {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, event);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["releasetype"] = "other";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "out";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "2010":
				if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], false));
                    newEvent.extendParam.useDefaultPageId = true;
				}
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);

				// 释放 KMC 加密会话（若存在）- 被叫拒接场景
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
					// 清除会话加密状态
					var callSession = cloudICP.util.callStatusMgr.allCalls[value["cid"]];
					if (callSession && callSession.encryptType === "E2EE") {
						callSession.encryptType = "";
						callSession.mikey = null;
					}
				}

				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: value["cid"]});
				} else {
					// 停止振铃音
					value["callee"] = to;
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);

					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE, event);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);
								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["releasetype"] = "self";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				} else if (call && call.callType == callStatusMgr.AMBIENCE) {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.RELEASE, event);

					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["releasetype"] = "self";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "out";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, event);


				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["releasetype"] = "self";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "out";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "2013":
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 停止振铃
					cloudICP.noplugin.closeRingtone(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

				}
			case "2016":
			case "2017":
			case "2018":
			case "2019":
			case "2024":
			case "2049":
			case "2052":
			case "2023":
			case "2033":
			case "2048":
				value["callee"] = to;
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 停止振铃
					cloudICP.noplugin.closeRingtone(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

				} else {
					// 释放 KMC 加密会话（若存在）- 插件模式呼出失败场景（对端忙/无应答/无法接通等，如 rsp=2013 sipcode=486）
					if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
						var kmcSid = cloudICP["_currentKmcSessionId"];
						cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
						cloudICP["_currentKmcSessionId"] = null;
						// 清除会话加密状态
						var callSession = cloudICP.util.callStatusMgr.allCalls[value["cid"]];
						if (callSession && callSession.encryptType === "E2EE") {
							callSession.encryptType = "";
							callSession.mikey = null;
						}
					}
					// 停止振铃音
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
	
					var paramForAudio =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}}"
							.format(
								parseInt(value["cid"])
							)
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(paramForAudio, true);
				}

				var user = cloudICP.userInfo["isdn"];
				var peerUser = value["callee"];
				if (user == peerUser) {
					peerUser = value["caller"];
				}
				cloudICP.util.callStatusMgr.deleteBroadcastFile(peerUser);
				cloudICP.util.callStatusMgr.deleteBroadcastBase64(peerUser);

				if (rsp == "2013") {
					//对端正在通话中
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '486' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '486' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":9, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "2016" || rsp == "2024" || rsp == "2052") {
					//对端无法接通
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '403' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '403' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":4, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "2018") {
					//对端号码不存在
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '404' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '404' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":5, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//本段没有权限
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '451' })
						} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
							if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
								sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '451' }});
							}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":6, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//对端没有权限
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '452' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '452' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":7, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "2017") {
					//对端无应答
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '480' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '480' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":8, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "") {
					//对端正忙
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '486' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '486' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":9, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				} else if (rsp == "2048" || rsp == "2023" || rsp == "2033" || rsp == "2049") {
					//拨打业务无法支持
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: '488' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialOutFailure", isConfByCid(value["cid"], false))) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: '488' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":10, \"delay\":0, \"duration\": 0, \"playcount\":1}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
	
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE, event, confInfo);

					newEvent["value"]["confId"] = confInfo["confInternalId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfFailure";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfFailure"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfFailure"]);
					break;
				}

				if (listentype && listentype == "1") {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.RELEASE, event);
					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialOutFailure";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
					break;
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);
					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialOutFailure";
					this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, event);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnDialOutFailure";
				this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialOutFailure"]);
				break;
			case "2041":
				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.NEW, event);

				newEvent["eventName"] = "OnHalfDialConnectProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnHalfDialConnectProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHalfDialConnectProceeding"]);
				break;
			case "2042":
				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
					// 关闭麦克风
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":true}}"
							.format(
								parseInt(value["cid"])
							);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event);

				newEvent["eventName"] = "OnStartRecvHalfDial";
				this.EVENT_LIST["VoiceNotify"]["OnStartRecvHalfDial"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnStartRecvHalfDial"]);
				break;
			case "2043":
				// 关闭麦克风
			
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					if (_mediaWssMap.has(value["cid"])) {
						let obj = _mediaWssMap.get(value["cid"]);
						obj["capture"].stop();
						obj["capture"] = null;
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
						funcId: FUNCID_ENUM.STOPCAPTUREBYCID,
						value: value["cid"],
					});
				} else {
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":true}}"
							.format(
								parseInt(value["cid"])
							);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				// var callStatusMgr = cloudICP.util.callStatusMgr;
				// callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);

				newEvent["eventName"] = "OnStopRecvHalfDial";
				this.EVENT_LIST["VoiceNotify"]["OnStopRecvHalfDial"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnStopRecvHalfDial"]);
				break;
			case "2045":
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					let VideoCapture = null;
					VideoCapture = new window.VideoCapture({
						// 设置语言为中文
						lang: 'zh',
            			showToast:false,
						// 设置数据格式（可选 YUV 或 H264）
						dataFormat: 'YUV',
						audioOutputFormat: Number(value["audio"]),
						ssrcAudio: value["audio_ssrc"],
						debugH264AndPcm: {
							debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
							downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
							rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
						},
						// 处理错误
						onError: (message, error) => {
							console.error('采集错误:', message, error);
						},
						// 处理成功
						onSuccess: message => {
							console.log('操作成功:', message);
						},
						// 处理媒体数据
						onData: videoData => {
							if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
								_mediaWssMap.get(value["cid"])["connect"].send(videoData);
							}
						},
						// previewElement: videoDomObj.localVideoDiv,
						preview: false,
						renderConverterYUV: false,
						microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
					});
					bindCaptureSendGate(VideoCapture, value["cid"]);
					// 初始化并开始采集
					await VideoCapture.init({
						video: false,
						audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
							sampleRate: 8000,
							channels: 1
						} : false),
						videoConstraints: {
							width: { ideal: cloudICP.dispatch.device.width || 1280 },
							height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
							frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
						},
						facingMode: 'user' // 使用前置摄像头
					});

					VideoCapture.start();

					if (_mediaWssMap.has(value["cid"])) {
						_mediaWssMap.get(value["cid"])["capture"] = VideoCapture;
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行					
					value.rsp = 2045;
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});;
				} else {
					// 打开麦克风
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":false}}"
							.format(
								parseInt(value["cid"])
							);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event);

				newEvent["eventName"] = "OnHalfDialSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnHalfDialSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHalfDialSuccess"]);
				break;
			case "2046":
				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);

				newEvent["eventName"] = "OnHalfDialFailure";
				this.EVENT_LIST["VoiceNotify"]["OnHalfDialFailure"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHalfDialFailure"]);
				break;
			case "2054":
				newEvent["eventName"] = "OnHoldSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"]);
				break;
			case "2055":
				newEvent["eventName"] = "OnUnholdSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"]);
				break;
			case "2056":
				newEvent["eventName"] = "OnReceiveDTMF";
				this.EVENT_LIST["VoiceNotify"]["OnReceiveDTMF"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnReceiveDTMF"]);
				break;
			case "2057": //mrs notify
				newEvent["eventName"] = "MRSInfoNotify";
				this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"]);
				break;
			case "2012":
				newEvent["eventName"] = "OnTalkingPrempted";
				this.EVENT_LIST["VoiceNotify"]["OnTalkingPrempted"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTalkingPrempted"]);
				break;
			case "2200":
				newEvent["eventName"] = "OnSpeech2Text";
				this.EVENT_LIST["VoiceNotify"]["OnSpeech2Text"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnSpeech2Text"]);
				break;
		}
	} else {
		//表示呼入
		switch (rsp) {
			case "2003":
				// 停止振铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 停止振铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 停止振铃
					cloudICP.noplugin.closeRingtone(value["cid"]);

					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let VideoCapture = null;
						let MspPlayer = null;

						VideoCapture = new window.VideoCapture({
							// 设置语言为中文
							lang: 'zh',
            				showToast:false,
							// 设置数据格式（可选 YUV 或 H264）
							dataFormat: 'YUV',
							audioOutputFormat: Number(value["audio"]),
							ssrcAudio: value["audio_ssrc"],
							debugH264AndPcm: {
								debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
								downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
								rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
							},
							// 处理错误
							onError: (message, error) => {
								console.error('采集错误:', message, error);
							},
							// 处理成功
							onSuccess: message => {
								console.log('操作成功:', message);
								if (sessionStorage.getItem('isLog')) {
									VideoCapture.setWasmLog(101, sessionStorage.getItem('isDebug') == 1 ? 1 : 0);
								}
							},
							// 处理媒体数据
							onData: videoData => {
								if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
									_mediaWssMap.get(value["cid"])["connect"].send(videoData);
								}
							},
							preview: false,
							renderConverterYUV: false,
							microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
						});
						bindCaptureSendGate(VideoCapture, value["cid"]);
						// 初始化并开始采集
						await VideoCapture.init({
							video: false,
							audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
								sampleRate: 8000,
								channels: 1
							} : false),
							videoConstraints: {
								width: { ideal: cloudICP.dispatch.device.width || 1280 },
								height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
								frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
							},
							facingMode: 'user' // 使用前置摄像头
						});

						VideoCapture.start();

						// 初始化 MspPlayer
						MspPlayer = new window.MspPlayer({
							// containerBox: videoDomObj.remoteVideoDiv,
							showControls: false, // 传入参数决定是否显示播放控制栏
							rtpConfig: { cid: value["cid"] },
							videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
							playerDebug: {
								isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
							},
							playerConfig: {
								audioConfig: {
									inputCodec: 'Int16',
									channels: 1,
									sampleRate: 8000,
									flushTime: 20,
									audioVolume: 0.5,
									deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
								},
								playConfig: {
									decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
									systemType : cloudICP.config.systemType,
								},
								mediaMode: {
									video: false,
									audio: true
								}
							}
						});
						const wssObj = {
							"cid": value["cid"],
							"connect": _mediaSDKServerWs,
							"player": MspPlayer,
							"capture": VideoCapture,
							"type": "audio",
						};
						_mediaWssMap.set(value["cid"], wssObj);
						return MspPlayer;
					}

					// 建立音视频连接
					if (!_mediaWssMap.has(value["cid"])) cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audio", hanndleData);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					// 停止振铃声
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});


					var iAudioSourceType = 'mic';	//iAudioSourceType标识语音业务音频源类别 0 - 音频源为:麦克风（一般语音业务）; 1 - 音频源为:wav文件（PSTN/PLMN语音广播）; 2 - 音频源为:amr格式base64字符串（PSTN/PLMN语音广播）
					// 建立音视频连接，并发送首包
					value.rsp = 2003;
					value.websocketType = "audio";
					value.iAudioSourceType = iAudioSourceType;
					value.audioSourceContent = null;
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});				
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);					
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;

				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call) call.tabPageId = reqId;
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.CONNECTING, event, 'in');

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfConnect";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);

					var ajaxCfg = {
						"type": "POST",
						"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
						"data": {
							"opt": "sub",
							"reqId": reqId,
							"confId": call["confId"]
						},
						"callback": function (data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnSubscribeConfFailure",
									"rsp": data["rsp"],
								}
								this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
								sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
							} else {
								cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
							}
						}
					}
					cloudICP.util.ajax(ajaxCfg);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event, 'in');

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				} else if (call && call.callType == callStatusMgr.AMBIENCE) {
					callStatusMgr.updateCallStatus(callStatusMgr.AMBIENCE, callStatusMgr.CONNECTING, event, 'in');

					newEvent["value"]["calltype"] = "ambience";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.CONNECTING, event, 'in');

				callStatusMgr.holdCall(event["value"]["cid"], reqId);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["fmt"] = "";
				newEvent["value"]["ptz"] = "";
				newEvent["value"]["mute"] = "";
				newEvent["eventName"] = "OnCallConnect";
				this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
				break;
			// 呼入振铃
			case "2002":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnDialInRinging", confInfo != undefined);
                    newEvent.extendParam.useDefaultPageId = true;
				}
				if (cloudICP.util.ringType != "1") {
					// 播放振铃音
					newEvent["value"]["caller"] = from;
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.playRingtone({ cid: value["cid"], stoneType: 'In' })
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						if (!isEventMultiSubscribed("OnDialInRinging", confInfo != undefined)) {
							sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.PLAYRINGTONE, 'value': { cid: value["cid"], stoneType: 'In' }});
						}
					} else {
						var param =
							"{\"description\":\"msp_play_tone\", \"cmd\": 131075, \"param\":{\"cid\": {0}, \"type\":0, \"delay\":0, \"duration\": 0, \"playcount\":0}, \"reqId\": \"{1}\"}"
								.format(
									parseInt(value["cid"]), reqId
								);
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					}
				}
				if (discreet_listenee != undefined && discreet_listenee != "0" && discreet_listenee != "") {
					var callStatusMgr = cloudICP.util.callStatusMgr;
					callStatusMgr.updateCallStatus(callStatusMgr.DISCREET, callStatusMgr.RINGING, event, 'in');

					newEvent["value"]["calltype"] = "discreetlisten";
					newEvent["value"]["src"] = discreet_listenee;
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialInRinging";
					this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"]);
					break;
				};

				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RINGING, event, confInfo, 'in');

					newEvent["value"]["confId"] = confInfo["confInternalId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfDialInRinging";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfDialInRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfDialInRinging"]);
					break;
				}

				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RINGING, event, 'in');

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["src"] = "";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnDialInRinging";
					this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RINGING, event, 'in');

				// 保存加密信息到呼叫会话
				cloudICP.util.callStatusMgr.saveCallEncryptInfo(callId, cloudICP.util.callStatusMgr.VOICE, encryptType, mikey, value["caller"], value["callee"], 'in');

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["src"] = "";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnDialInRinging";
				this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnDialInRinging"]);
				break;
			case "2007":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallConnect", isConfByCid(value["cid"] , false) && confInfo != undefined);
                    newEvent.extendParam.useDefaultPageId = true;
				}
				// 停止振铃音
				if (-1 !== cloudICP.config["mode"].indexOf("explore")) {
					let logContent = value["cid"] + " 停止振铃音" ;
					cloudICP.util.serverLogger("info", logContent);
				}
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);

					// 语音点呼
					let hanndleData = async function hanndleData(_mediaSDKServerWs, params, mspPlayConfig) {
						let VideoCapture = null;
						let MspPlayer = null;

						VideoCapture = new window.VideoCapture({
							// 设置语言为中文
							lang: 'zh',
            				showToast:false,
							// 设置数据格式（可选 YUV 或 H264）
							dataFormat: 'YUV',
							audioOutputFormat: Number(value["audio"]),
							ssrcAudio: value["audio_ssrc"],
							debugH264AndPcm: {
								debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
								downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
								rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
							},
							// 处理错误
							onError: (message, error) => {
								console.error('采集错误:', message, error);
							},
							// 处理成功
							onSuccess: message => {
								console.log('操作成功:', message);
							},
							// 处理媒体数据
							onData: videoData => {
								if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
									_mediaWssMap.get(value["cid"])["connect"].send(videoData);
								}
							},
							preview: false,
							renderConverterYUV: false,
							microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
						});
						bindCaptureSendGate(VideoCapture, value["cid"]);
						// 初始化并开始采集
						await VideoCapture.init({
							video: false,
							audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
								sampleRate: 8000,
								channels: 1
							} : false),
							videoConstraints: {
								width: { ideal: cloudICP.dispatch.device.width || 1280 },
								height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
								frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
							},
							facingMode: 'user' // 使用前置摄像头
						});

						VideoCapture.start();

						// 初始化 MspPlayer
						MspPlayer = new window.MspPlayer({
							// containerBox: videoDomObj.remoteVideoDiv,
							showControls: false, // 传入参数决定是否显示播放控制栏
							rtpConfig: { cid: value["cid"] },
							videoFormat: value["videopttype"] == '102' ? 'h264' : 'h265', // h264 或 h265，目前仅支持这两个
							playerDebug: {
								isSavedReceivedPCM: sessionStorage.getItem('isDebug') == 1 ? true : false
							},
							playerConfig: {
								audioConfig: {
									inputCodec: 'Int16',
									channels: 1,
									sampleRate: 8000,
									flushTime: 20,
									audioVolume: 0.5,
									deviceId:cloudICP.config['devInfo']?.speakerId? cloudICP.config['devInfo']?.speakerId:undefined
								},
								playConfig: {
									decodeType: true, // 纯音频固定 wasm：缺省会被 MspPlayer 按 webcodecs 探测，无 VideoDecoder 的浏览器会抛错
									systemType : cloudICP.config.systemType,
								},
								mediaMode: {
									video: false,
									audio: true
								}
							}
						});

						const wssObj = {
							"cid": value["cid"],
							"connect": _mediaSDKServerWs,
							"player": MspPlayer,
							"capture": VideoCapture,
							"type": "audio",
						};
						_mediaWssMap.set(value["cid"], wssObj);
						return MspPlayer;
					}

					// 建立音视频连接，并发送首包
					cloudICP.dispatch.noplugin.buildWebsocketCon(value, "audio", hanndleData);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					// 停止振铃
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					// 建立音视频连接	
					value.rsp = 2007;
					value.websocketType = "audio";
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});	
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;


				if (discreet_listenee != undefined && discreet_listenee != "0" && discreet_listenee != "") {
					var callStatusMgr = cloudICP.util.callStatusMgr;
					callStatusMgr.updateCallStatus(callStatusMgr.DISCREET, callStatusMgr.CONNECTING, event, 'in');

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["calltype"] = "discreetlisten";
					newEvent["value"]["src"] = discreet_listenee;
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				};

				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VOICECONF && confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.CONNECTING, event, confInfo, 'in');

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfConnect";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfConnect"]);

					var ajaxCfg = {
						"type": "POST",
						"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
						"data": {
							"opt": "sub",
							"reqId": reqId,
							"confId": call["confId"]
						},
						"callback": function (data) {
							if (data["rsp"] != "0") {
								var retEvent = {
									"eventName": "OnSubscribeConfFailure",
									"rsp": data["rsp"],
								}
								this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"].event = retEvent;
								sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnSubscribeConfFailure"]);
							} else {
								cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] = true;
							}
						}
					}
					cloudICP.util.ajax(ajaxCfg);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event, 'in');

					callStatusMgr.holdCall(event["value"]["cid"], reqId);

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["ptz"] = "";
					newEvent["value"]["mute"] = "";
					newEvent["eventName"] = "OnCallConnect";
					this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.CONNECTING, event, 'in');

				callStatusMgr.holdCall(event["value"]["cid"], reqId);

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnCallConnect";
				this.EVENT_LIST["VoiceNotify"]["OnCallConnect"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallConnect"]);
				break;
			case "2040":
				if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnConnectProceeding");
                    newEvent.extendParam.useDefaultPageId = true;
				}
				newEvent["value"]["caller"] = from;
				var callStatusMgr = cloudICP.util.callStatusMgr;
				if (confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.NEW, event, confInfo, 'in');
					break;
				}
				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.NEW, event, 'in');

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["src"] = "";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnConnectProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"]);
				break;
			case "2009":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], false) && confInfo != undefined);
					newEvent.extendParam.useDefaultPageId = true;
				}
			case "2011":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], false) && confInfo != undefined);
					newEvent.extendParam.useDefaultPageId = true;
				}

				// 释放 KMC 加密会话（若存在）；无论 KMC 是否就绪，业务释放后都清空会话标识，避免残留
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
				}

				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);
				// 停止振铃音
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					cloudICP.noplugin.closeRingtone(value["cid"]);
					// 关闭连接
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: value["cid"]});
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
	
					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				if (event["rsp"] == "2009" && discreet_listenee != undefined && discreet_listenee != "0" &&
					discreet_listenee != "") {
					var callStatusMgr = cloudICP.util.callStatusMgr;
					callStatusMgr.updateCallStatus(callStatusMgr.DISCREET, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["calltype"] = "discreetlisten";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				};

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VOICECONF && confInfo != undefined) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE, event, confInfo, 'in');

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);

								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["releasetype"] = "other";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, event, 'in');

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["releasetype"] = "other";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "2010":
				if (reqId == undefined || reqId == '' || reqId == '0') {
					reqId = setDefaultPageId("OnCallRelease", isConfByCid(value["cid"], false));
                    newEvent.extendParam.useDefaultPageId = true;
				}
				cloudICP.util.callStatusMgr.delMediaModeInfo(value["cid"]);

				// 释放 KMC 加密会话（若存在）- 被叫拒接场景
				if (cloudICP.kmcClient && cloudICP.kmcClient.kmcInited && cloudICP["_currentKmcSessionId"] !== null && cloudICP["_currentKmcSessionId"] !== undefined) {
					var kmcSid = cloudICP["_currentKmcSessionId"];
					cloudICP.kmcClient.releaseSession(kmcSid).catch(function() {});
					cloudICP["_currentKmcSessionId"] = null;
					// 清除会话加密状态
					var callSession = cloudICP.util.callStatusMgr.allCalls[value["cid"]];
					if (callSession && callSession.encryptType === "E2EE") {
						callSession.encryptType = "";
						callSession.mikey = null;
					}
				}

				// 停止振铃音
				newEvent["value"]["caller"] = from;
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					// 关闭连接
					cloudICP.noplugin.closeRingtone(value["cid"]);
					cloudICP.dispatch.noplugin.closeMspPlayerAndDom(value["cid"]);
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, 'value': value["cid"]});

					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSEMSPPLAYERANDDOM,value: value["cid"]});
				} else {
					var param = "{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
						parseInt(value["cid"]), reqId
					);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
					// 删除音频媒体通道
					var param =
						"{\"description\":\"msp_delete_audio_channel\", \"cmd\": 65538, \"param\":{\"resID\":{0}}, \"reqId\": \"{1}\"}"
							.format(
								parseInt(value["cid"]), reqId
							)
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(param, true);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				var call = callStatusMgr.allCalls[event["value"]["cid"]];
				if (call && call.callType == callStatusMgr.VOICECONF) {
					callStatusMgr.updateCallStatus(callStatusMgr.VOICECONF, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["confId"] = call["confId"];
					newEvent["value"]["isVideo"] = "false";
					newEvent["value"]["fmt"] = "";
					newEvent["eventName"] = "OnConfRelease";
					this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnConfRelease"]);

					setTimeout(function () {
						var mconfInfo = cloudICP.util.callStatusMgr.confMgr[call["confId"]];
						if (mconfInfo != null && ((mconfInfo["isEnding"] != undefined && mconfInfo[
							"isEnding"] == true) || (mconfInfo["value"]["confStatus"]["status"] ==
								"End"))) {
							return;
						}
						if (cloudICP.util.callStatusMgr.confSubMgr[call["confId"]] == undefined || cloudICP
							.util.callStatusMgr.confSubMgr[call["confId"]] != true) {
							return;
						}
						var ajaxCfg = {
							"type": "POST",
							"url": cloudICP.getSdkServerUrl() + "/v1/phoneconf/" + cloudICP.userInfo["isdn"],
							"data": {
								"opt": "unsub",
								"reqId": reqId,
								"confId": call["confId"]
							},
							"callback": function (data) {
								if (data["rsp"] != "0") {
									var retEvent = {
										"eventName": "OnUnsubscribeConfFailure",
										"rsp": data["rsp"],
									}
									this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"].event = retEvent;
									sendEvent2Page(reqId, this.EVENT_LIST["PhoneConfNotify"]["OnUnsubscribeConfFailure"]);

								}
							}
						}
						cloudICP.util.ajax(ajaxCfg);
					}, 500);
					break;
				} else if (call && call.callType == callStatusMgr.HALFVOICE) {
					callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event, 'in');

					newEvent["value"]["calltype"] = "halfdial";
					newEvent["value"]["releasetype"] = "self";
					newEvent["value"]["fmt"] = "";
					newEvent["value"]["src"] = "";
					newEvent["value"]["direction"] = "in";
					newEvent["eventName"] = "OnCallRelease";
					this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
					sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
					break;
				}

				callStatusMgr.updateCallStatus(callStatusMgr.VOICE, callStatusMgr.RELEASE, event, 'in');

				newEvent["value"]["calltype"] = "voice";
				newEvent["value"]["releasetype"] = "self";
				newEvent["value"]["fmt"] = "";
				newEvent["value"]["src"] = "";
				newEvent["value"]["direction"] = "in";
				newEvent["eventName"] = "OnCallRelease";
				this.EVENT_LIST["VoiceNotify"]["OnCallRelease"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnCallRelease"]);
				break;
			case "2027":
				// 被人工转接通知
				newEvent["eventName"] = "OnTransferNotify";
				this.EVENT_LIST["VoiceNotify"]["OnTransferNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTransferNotify"]);
				break;
			case "2012":
				newEvent["eventName"] = "OnTalkingPrempted";
				this.EVENT_LIST["VoiceNotify"]["OnTalkingPrempted"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTalkingPrempted"]);
				break;
			case "2029":
                if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnTalkingEmergencyCallStart");
                    newEvent.extendParam.useDefaultPageId = true;
                }
				newEvent["eventName"] = "OnTalkingEmergencyCallStart";
				this.EVENT_LIST["VoiceNotify"]["OnTalkingEmergencyCallStart"].event = newEvent;
                sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnTalkingEmergencyCallStart"]);
				break;
			case "2041":
				if (reqId == undefined || reqId == '' || reqId == '0') {
                    reqId = setDefaultPageId("OnConnectProceeding");
                    newEvent.extendParam.useDefaultPageId = true;
				}
				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.NEW, event, 'in');

				newEvent["value"]["calltype"] = "halfdial";
				newEvent["value"]["direction"] = "in";
				newEvent["value"]["src"] = "";
				newEvent["value"]["fmt"] = "";
				newEvent["eventName"] = "OnConnectProceeding";
				this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnConnectProceeding"]);
				break;
			case "2042":
				if (-1 == cloudICP.config["mode"].indexOf("explore")) {
					// 关闭麦克风
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":true}}"
							.format(
								parseInt(value["cid"])
							);

					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event, 'in');

				newEvent["eventName"] = "OnStartRecvHalfDial";
				this.EVENT_LIST["VoiceNotify"]["OnStartRecvHalfDial"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnStartRecvHalfDial"]);
				break;
			case "2043":
				// 关闭麦克风
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					if (_mediaWssMap.has(value["cid"])) {
						let obj = _mediaWssMap.get(value["cid"]);
						obj["capture"].stop();
						obj["capture"] = null;
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行
					sendMsg2Page(tabPageId, MessageType.WORKER_REQUEST, {
						funcId: FUNCID_ENUM.STOPCAPTUREBYCID,
						value: value["cid"],
					});
				} else {
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":true}}"
							.format(
								parseInt(value["cid"])
							);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				// var callStatusMgr = cloudICP.util.callStatusMgr;
				// callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event);

				newEvent["eventName"] = "OnStopRecvHalfDial";
				this.EVENT_LIST["VoiceNotify"]["OnStopRecvHalfDial"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnStopRecvHalfDial"]);
				break;
			case "2045":
				if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
					let VideoCapture = new window.VideoCapture({
						// 设置语言为中文
						lang: 'zh',
            			showToast:false,
						// 设置数据格式（可选 YUV 或 H264）
						dataFormat: 'YUV',
						audioOutputFormat: Number(value["audio"]),
						ssrcAudio: value["audio_ssrc"],
						debugH264AndPcm: {
							debug: sessionStorage.getItem('isDebug') == 1 ? true : false,
							downloadPCMAndH265: sessionStorage.getItem('isDebug') == 1 ? true : false,
							rtpARMDataChunks: sessionStorage.getItem('isDebug') == 1 ? true : false
						},
						// 处理错误
						onError: (message, error) => {
							console.error('采集错误:', message, error);
						},
						// 处理成功
						onSuccess: message => {
							console.log('操作成功:', message);
						},
						// 处理媒体数据
						onData: videoData => {
							if (_mediaWssMap.has(value["cid"]) && _mediaWssMap.get(value["cid"])?.connect?.readyState === 1) {
								_mediaWssMap.get(value["cid"])["connect"].send(videoData);
							}
						},
						// previewElement: videoDomObj.localVideoDiv,
						preview: false,
						renderConverterYUV: false,
						microphoneDeviceId:cloudICP.config['devInfo']?.micId? cloudICP.config['devInfo']?.micId:undefined
						// renderConverterYUVBox: videoDomObj.remoteVideoDiv,
					});
					bindCaptureSendGate(VideoCapture, value["cid"]);
					// 初始化并开始采集
					await VideoCapture.init({
						video: false,
						audio: getMicAudioConstraintsSafe(cloudICP.dispatch.device.audioDevices.length > 0 ? {
							sampleRate: 8000,
							channels: 1
						} : false),
						videoConstraints: {
							width: { ideal: cloudICP.dispatch.device.width || 1280 },
							height: { ideal: (cloudICP.dispatch.device.width * 9) / 16 || 720 },
							frameRate: { ideal: cloudICP.dispatch.device.frameRate || 30 }
						},
						facingMode: 'user' // 使用前置摄像头
					});

					VideoCapture.start();

					if (_mediaWssMap.has(value["cid"])) {
						_mediaWssMap.get(value["cid"])["capture"] = VideoCapture;
					}
				} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //aaron_debug work.js postmessage() 多窗口需要在页面执行					
					value.rsp = 2045;
					sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.STARTMEDIA, 'value': value});;
				} else {
					// 打开麦克风
					var mediaParam =
						"{\"description\":\"msp_mute_audio_channel\", \"cmd\": 65549, \"param\":{\"resID\": {0}, \"mute\":false}}"
							.format(
								parseInt(value["cid"])
							);
	
					cloudICP.dispatch.webSocket.sendDataToMediaSDK(mediaParam);
				}

				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.CONNECTING, event, 'in');

				newEvent["eventName"] = "OnHalfDialSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnHalfDialSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHalfDialSuccess"]);
				break;
			case "2046":
				var callStatusMgr = cloudICP.util.callStatusMgr;
				callStatusMgr.updateCallStatus(callStatusMgr.HALFVOICE, callStatusMgr.RELEASE, event, 'in');

				newEvent["eventName"] = "OnHalfDialFailure";
				this.EVENT_LIST["VoiceNotify"]["OnHalfDialFailure"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHalfDialFailure"]);
				break;
			case "2054":
				newEvent["eventName"] = "OnHoldSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnHoldSuccess"]);
				break;
			case "2055":
				newEvent["eventName"] = "OnUnholdSuccess";
				this.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnUnholdSuccess"]);
				break;
			case "2056":
				newEvent["eventName"] = "OnReceiveDTMF";
				this.EVENT_LIST["VoiceNotify"]["OnReceiveDTMF"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnReceiveDTMF"]);
				break;
			case "2057": //mrs notify
				newEvent["eventName"] = "MRSInfoNotify";
				this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["MRSInfoNotify"]);
				break;
			case "2058": //voice linkphone notify
				// 话机联动：绑定的硬话机已先接听（BCC 发来 OPTIONS linkedphone=1 上报为 2058），
				// 停止 2002（OnDialInRinging）触发的呼入振铃，避免 jssdk 振铃至超时
				if (value != undefined && value["cid"] != undefined) {
					if (-1 !== cloudICP.config["mode"].indexOf("explore_one")) {
						cloudICP.noplugin.closeRingtone(value["cid"]);
					} else if (-1 !== cloudICP.config["mode"].indexOf("explore_more")) { //多窗口需要在页面执行
						sendMsg2Page(reqId, MessageType.WORKER_REQUEST, {'funcId': FUNCID_ENUM.CLOSERINGTONE, value: value["cid"]});
					} else {
						var stopLinkedPhoneToneParam =
							"{\"description\":\"msp_stop_tone\", \"cmd\": 131076, \"param\":{\"cid\": {0}}, \"reqId\": \"{1}\"}".format(
								parseInt(value["cid"]), reqId
							);
						cloudICP.dispatch.webSocket.sendDataToMediaSDK(stopLinkedPhoneToneParam, true);
					}
				}
				newEvent["eventName"] = "OnLinkedPhoneNotify";
				this.EVENT_LIST["VoiceNotify"]["OnLinkedPhoneNotify"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnLinkedPhoneNotify"]);
				break; //原缺失 break，会穿透到 case "2200" 误报 OnSpeech2Text
			case "2200":
				newEvent["eventName"] = "OnSpeech2Text";
				this.EVENT_LIST["VoiceNotify"]["OnSpeech2Text"].event = newEvent;
				sendEvent2Page(reqId, this.EVENT_LIST["VoiceNotify"]["OnSpeech2Text"]);
				break;
		}
	};
}

/**
 * 语音事件通知
 */
ICPSDK_Dispatch_Event.prototype.delAINotify = async function (event) {
	
	var reqId = event.reqId;
	if (reqId == null || reqId == undefined) { reqId = "0"; }

	var rsp = event["rsp"];
	if (undefined == rsp) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delAINotify: rsp is undefined."
		});
		return;
	}

	var value = event["value"];
	if (undefined == value) {
		cloudICP.util.log(tabPageId, {
			"logLevel": "error",
			"logMsg": "delAINotify: value is undefined."
		});
		return;
	}

	var newEvent = {
		"eventName": "",
		"rsp": rsp,
		"value": value
	}
    newEvent.extendParam = {};

	
	// AI事件处理
	switch (rsp) {
		case "4001": // AI摘要事件
		{
			newEvent["eventName"] = "OnAIAbstract";
			this.EVENT_LIST["AINotify"]["OnAIAbstract"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["AINotify"]["OnAIAbstract"]);
			break;
		}
		case "4002": // AI交互式应答事件
		{
			newEvent["eventName"] = "OnAIChat";
			this.EVENT_LIST["AINotify"]["OnAIChat"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["AINotify"]["OnAIChat"]);
			break;
		}
		case "4003": // AI会议转文字事件
		{
			newEvent["eventName"] = "OnAIConf2Text";
			this.EVENT_LIST["AINotify"]["OnAIConf2Text"].event = newEvent;
			sendEvent2Page(reqId, this.EVENT_LIST["AINotify"]["OnAIConf2Text"]);
			break;
		}
		default:
			cloudICP.util.log(tabPageId, {
				"logLevel": "warn",
				"logMsg": "delAINotify: AI msg not handle, rsp is " + rsp
			});
			break;
	}
}

