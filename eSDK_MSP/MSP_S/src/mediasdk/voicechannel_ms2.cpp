/* *******************************************************************
Copyright 2012,TD-Tech. Co., Ltd.
Filename:    voicechannel_ms2.cpp
Author:      Wang Kai
Created:     2012/10/08 14:50
Description:  基于MediaStream2(in Linphone)的 AudioChannel 实现类,包括话音和振铃音
主要借助于 MediaStream2中的audiostream 结构及相应的函数来实现
并提供音量，回声，增益等控制
******************************************************************** */

#include "voicechannel_ms2.h"
#include "media_util.h"
#include "media_common.h"
#include "kmc_rtp_module.h"
#include "mediastreamer2/msvolume.h"
#include "mediastreamer2/msrtp.h"
#include "mediastreamer2/msfilerec.h"
#include "mediastreamer2/msequalizer.h"
#include "mediastreamer2/mssndcard.h"
#include "mediastreamer2/msaudiomixer.h"
#include "mediastreamer2/msfilter.h"
#include "mutex_lock.h"
#include <mmsystem.h>
#include "media_log.h"
#include "lpconfig.h"
#include "StringUtil.h"

#define MAX_WAIT_TIME 5000

#pragma comment(lib, "Winmm")

extern "C" {
void record_init(RecordStream **stream);
void record_start(AudioStream *audio, RecordStream *stream, const char *filename);
void record_stop(AudioStream *audio, RecordStream *stream);
int audio_stream_start_record2(AudioStream *stream, RecordStream *rec_stream, RtpProfile *profile, const char *remip,
    int remport, int rem_rtcp_port, int payload, int jitt_comp, const char *infile, const char *outfile,
    MSSndCard *playcard, MSSndCard *captcard, bool_t use_ec);

void audio_stream_stop_record2(AudioStream *stream, RecordStream *rec_stream);
void record_stream_mute_mic(RecordStream *record_stream, bool_t mute);
void setLocalRecordParam(const char* path);
std::string getRecordPath(const std::string userId);
}

void VoiceChannelMS2::SetAudioParams(int pattern_jitter)
{
    int jitt_audio_size = lp_config_get_int(get_cfg(), "sound", "a_jitt_buf_size", 200);
    int jitt_audio_min_size = lp_config_get_int(get_cfg(), "sound", "a_jitt_min_size", 80);
    int jitt_audio_nom_size = lp_config_get_int(get_cfg(), "sound", "a_jitt_nom_size", 80);
    int jitt_audio_smooth_nom_size = lp_config_get_int(get_cfg(), "sound", "a_jitt_smooth_nom_size", 680);
    int jitt_audio_adaptive = lp_config_get_int(get_cfg(), "sound", "a_jitt_adaptive", 1);
    int jitt_video_shrink_percent = lp_config_get_int(get_cfg(), "dcconf", "shrink_percent_jitter", 90);

    JBParameters jbp;
    /* configure jitter buffer with working default parameters */
    jbp.min_size = jitt_audio_min_size;
    jbp.nom_size = jitt_audio_nom_size;
    jbp.shrink_percent = jitt_video_shrink_percent;

    if (1 == pattern_jitter) {
        jbp.nom_size = jitt_audio_smooth_nom_size;
    }
    jbp.max_size = -1;
    jbp.max_packets = jitt_audio_size; /* maximum number of packet allowed to be queued */
    jbp.adaptive = jitt_audio_adaptive;

    ms_message("audio jitt_video_nom_size: %d", jbp.nom_size);
    ms_message("audio jitt_pattern_jitter: %d", pattern_jitter);
    ms_message("audio jitt_shrink_percent: %d", jbp.shrink_percent);
    ms_message("audio max_packets: %d", jbp.max_packets);

    rtp_session_set_jitter_buffer_params(this->audio_stream_->session, &jbp);
}

static void _pre_configure_audio_stream(struct _LpConfig *config, AudioStream *st, int pattern_jitter)
{
    bool_t use_gc = lp_config_get_int(config, "control", "use_gc", 0);
    // bool_t mic_agc=lp_config_get_float(config,"control","mic_agc_enabled",0);
    bool_t eq_active = lp_config_get_int(config, "control", "use_eq", 0);
    bool_t use_ng = lp_config_get_int(config, "control", "use_ng", 0);
    bool_t use_agc = lp_config_get_int(config, "control", "speex_use_agc", 0);
    // bool_t p2p_ec=lp_config_get_int(config,"control","use_ec_p2p",1);
    // bool_t p2g_ec=lp_config_get_int(config,"control","use_ec_p2g",0);


    bool_t use_webrtc_agc = lp_config_get_int(config, "sound", "use_webrtc_agc", 0);
    int webrtc_agc_level = lp_config_get_int(config, "sound", "webrtc_agc_level", 14);
    int webrtc_agc_interval = lp_config_get_int(config, "sound", "webrtc_agc_interval", 1000);
    bool_t use_webrtc_ns = lp_config_get_int(config, "sound", "use_webrtc_ns", 0);
    int webrtc_ns_mod = lp_config_get_int(config, "sound", "webrtc_ns_mod", 0);
    int webrtc_ns_sample = lp_config_get_int(config, "sound", "webrtc_ns_saple", 8000);


    st->use_gc = use_gc;
    // st->use_agc = mic_agc;    //MIC_AGC打开时mediastream会崩溃！MIC目前使用静态增益
    st->eq_active = eq_active;
    st->use_ng = use_ng;
    st->use_agc = use_agc;

    st->use_webrtc_agc = use_webrtc_agc;
    st->webrtc_agc_level = webrtc_agc_level;
    st->webrtc_agc_interval = webrtc_agc_interval;

    st->use_webrtc_ns = use_webrtc_ns;
    st->webrtc_ns_mod = webrtc_ns_mod;
    st->webrtc_ns_sample = webrtc_ns_sample;

    int tail_len_ms = lp_config_get_int(config, "sound", "ec_tail_len", 60);
    int delay_ms = lp_config_get_int(config, "sound", "ec_delay", 0);
    int framesize = lp_config_get_int(config, "sound", "ec_frame_size", 128);
    st->ec_tail_len = tail_len_ms;
    st->ec_delay = delay_ms;
    st->ec_framesize = framesize;
    // audio_stream_set_echo_canceller_params(st, tail_len_ms, delay_ms, framesize);

    ms_message("use_webrtc_agc: %d level: %d interval: %d", st->use_webrtc_agc, st->webrtc_agc_level,
        st->webrtc_agc_interval);
    ms_message("use_webrtc_ns: %d mod: %d sample: %d", st->use_webrtc_ns, st->webrtc_ns_mod, st->webrtc_ns_sample);
    ms_message("speex_use_agc: %d", st->use_agc);
}

static void parametrize_equalizer(struct _LpConfig *config, AudioStream *st)
{
    if (st->equalizer) {
        MSFilter *f = st->equalizer;
        int enabled = lp_config_get_int(config, "sound", "eq_active", 0);
        const char *gains = lp_config_get_string(config, "sound", "eq_gains", NULL);
        ms_filter_call_method(f, MS_EQUALIZER_SET_ACTIVE, &enabled);
        if (enabled) {
            if (gains) {
                do {
                    int bytes;
                    MSEqualizerGain g;
                    if (sscanf_s(gains, "%f:%f:%f %n", &g.frequency, sizeof(g.frequency), &g.gain, sizeof(g.gain),
                        &g.width, sizeof(g.width), &bytes, sizeof(bytes)) == 3) {
                        ms_message("Read equalizer gains: %f(~%f) --> %f", g.frequency, g.width, g.gain);
                        ms_filter_call_method(f, MS_EQUALIZER_SET_GAIN, &g);
                        gains += bytes;
                    } else
                        break;
                } while (1);
            }
        }
    }
}

static void _post_configure_audio_stream(AudioStream *st, struct _LpConfig *config, bool_t muted)
{
    float mic_gain = lp_config_get_float(config, "control", "mic_gain", 1);
    float thres = 0;
    // float recv_gain;
    float ng_thres = lp_config_get_float(config, "sound", "ng_thres", 0.05f);
    float ng_floorgain = lp_config_get_float(config, "sound", "ng_floorgain", 0);
    int dc_removal = lp_config_get_int(config, "sound", "dc_removal", 0);

    if (!muted)
        audio_stream_set_mic_gain(st, mic_gain);
    else
        audio_stream_set_mic_gain(st, 0);

    if (st->volsend) {
        // ms_filter_call_method(st->volsend,MS_VOLUME_REMOVE_DC,&dc_removal);    /*modified by tanghailang */
        // float speed=lp_config_get_float(config,"sound","el_speed",-1);
        thres = lp_config_get_float(config, "sound", "el_thres", -1);
        // float force=lp_config_get_float(config,"sound","el_force",-1);
        // int sustain=lp_config_get_int(config,"sound","el_sustain",-1);
        // float transmit_thres=lp_config_get_float(config,"sound","el_transmit_thres",-1);

        MSFilter *f = NULL;
        f = st->volsend;
        /*
        if (speed==-1) speed=0.03;
        if (force==-1) force=25;
        ms_filter_call_method(f,MS_VOLUME_SET_EA_SPEED,&speed);
        ms_filter_call_method(f,MS_VOLUME_SET_EA_FORCE,&force);
        if (thres!=-1)
        ms_filter_call_method(f,MS_VOLUME_SET_EA_THRESHOLD,&thres);
        if (sustain!=-1)
        ms_filter_call_method(f,MS_VOLUME_SET_EA_SUSTAIN,&sustain);
        if (transmit_thres!=-1)
        ms_filter_call_method(f,MS_VOLUME_SET_EA_TRANSMIT_THRESHOLD,&transmit_thres);
        */
        ms_filter_call_method(st->volsend, MS_VOLUME_SET_NOISE_GATE_THRESHOLD, &ng_thres);
        ms_filter_call_method(st->volsend, MS_VOLUME_SET_NOISE_GATE_FLOORGAIN, &ng_floorgain);
    }
    if (st->volrecv) {
        // parameters for a limited noise-gate effect, using echo limiter threshold
        // float floorgain = 1/mic_gain;
        // int spk_agc=lp_config_get_int(config,"control","speaker_agc_enabled",0);
        float spk_static_gain = lp_config_get_float(config, "control", "playback_gain_db", 10.0);

        ms_filter_call_method(st->volrecv, MS_VOLUME_SET_DB_GAIN, &spk_static_gain);
        UBP_MEDIA_SDK_INFO("volrecv db_gain is set to " << spk_static_gain);
        // ms_filter_call_method(st->volrecv, MS_VOLUME_ENABLE_AGC, &spk_agc);
        // ms_filter_call_method(st->volrecv,MS_VOLUME_SET_NOISE_GATE_THRESHOLD,&ng_thres);
        // ms_filter_call_method(st->volrecv,MS_VOLUME_SET_NOISE_GATE_FLOORGAIN,&floorgain);
    }
    // parametrize_equalizer(config,st);
}

VoiceChannelMS2::VoiceChannelMS2(MSISDN64 rid_)
{
    // rid=callInfo->getTo();
    rid = rid_;

    playing_ = true;
    sending_ = true;
    recording_ = false;
    gain_ = 0;
    audio_stream_ = NULL;
    ring_stream_ = NULL;
    m_profile = NULL;

    pt_ = -1;

    ec_ = false;

    manager = NULL; /* added by tanghailang */
    stopCallback = NULL;
    callbackId = -1;

    // [TDTECH-jinglai.li-20151202]{
    // add for encryption
    mEncryptionType = ENCRYPTION_GETKEY_FROMLOCAL;
    mEnableEncryption = false;
    mEncryptionIndex = 0;
    // [TDTECH-jinglai.li-20151202]{

    // === KMC 加密初始化（新增） ===
    m_useKmcEncryption = false;
    m_kmcSessionId = 0;
    m_kmcModule = nullptr;

    audioInThread = NULL;
    audioOutThread = NULL;
    natProbeThread = NULL;

    isHoldCalled = false;
    foreverSendNat = false;
    isBroadcast = false;

    natMutex = NULL;
    audioInMutex = NULL;
    audioOutMutex = NULL;
    devMutex = ::CreateMutex(NULL, FALSE, NULL);
    mMSFilterNotifyFunc = nullptr;
    mGroupNumber = "";
    mediaDataCallbakFuncPtr = nullptr;
    mediaDataSwitch = 0;    // 默认为 0 是 关闭透传, 1为开启透传
}

VoiceChannelMS2::~VoiceChannelMS2()
{
    //  fflush(stdout);
    //  StopRing();

    //  if (audio_stream_)
    //    audio_stream_stop(audio_stream_);
    //    audio_stream_ = 0;

    // V1121.09(P1-7): best-effort reclaim of thread/event handles on abnormal paths
    if (audioInThread != NULL) {
        if (audioInMutex != NULL) { SetEvent(audioInMutex); }
        ms_thread_join(audioInThread, NULL);
        audioInThread = NULL;
    }
    if (audioOutThread != NULL) {
        if (audioOutMutex != NULL) { SetEvent(audioOutMutex); }
        ms_thread_join(audioOutThread, NULL);
        audioOutThread = NULL;
    }
    if (natProbeThread != NULL) {
        if (natMutex != NULL) { SetEvent(natMutex); }
        ms_thread_join(natProbeThread, NULL);
        natProbeThread = NULL;
    }
    if (audioInMutex != NULL) { CloseHandle(audioInMutex); audioInMutex = NULL; }
    if (audioOutMutex != NULL) { CloseHandle(audioOutMutex); audioOutMutex = NULL; }
    if (natMutex != NULL) { CloseHandle(natMutex); natMutex = NULL; }

    /* added by tanghailang */
    if (manager != NULL) {
        delete manager;
        manager = NULL;
    }
    CloseHandle(devMutex);
}

// void VoiceChannelMS2::SetRecord(bool record)
// {
//    if (this->audio_stream_==NULL) {
//        UBP_MEDIA_SDK_ERROR("audio stream doesn't exist");
//        return ;
//    }
//
//    recording_ = record;
//    if (record)
//        UpdateAudio_StartRecord();
//    else
//        UpdateAudio_StopRecord();
//
//    UBP_MEDIA_SDK_INFO("set voice channel recording to " <<record);
//    return ;
//
// }

// [TDTECH-jinglai.li-20151202]{
// add for encryption
void VoiceChannelMS2::setEncrypTionType(int encrypType)
{
    mEncryptionType = encrypType;
}

void VoiceChannelMS2::setEncrypTionKeyIndex(int encrypIndex)
{
    mEncryptionIndex = encrypIndex;
}

void VoiceChannelMS2::enableEncryption()
{
    mEnableEncryption = true;
}

void VoiceChannelMS2::disableEncryption()
{
    mEnableEncryption = false;
}
// [TDTECH-jinglai.li-20151202]{

void VoiceChannelMS2::SetRecord(bool record, std::string filepath)
{
    if (this->audio_stream_ == NULL) {
        UBP_MEDIA_SDK_ERROR("audio stream doesn't exist");
        return;
    }

    recording_ = record;

    if (record) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::SetRecord B record = " << record);
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::SetRecord B filepath = " << filepath.c_str());
        audio_stream_mixed_record_open(this->audio_stream_, filepath.c_str());
        int ret = audio_stream_mixed_record_start(this->audio_stream_);
        if (ret != 0) {
            UBP_MEDIA_SDK_INFO("VoiceChannelMS2::SetRecord record start failed");
            return;
        }
        UserConfigAudio(this->sending_, this->playing_);
    } else {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::SetRecord stop record file");
        audio_stream_mixed_record_stop(this->audio_stream_);
    }

    return;
}

float muteDBGain = -30; // 静音的DBGain
void VoiceChannelMS2::SetPlayout(bool playout)
{
    // 单个呼叫的喇叭静音控制

    if (!playout) {
        UBP_MEDIA_SDK_INFO("mute speaker");
        this->gain_ = GetPlaybackGainDB();
        SetPlaybackGainDB(muteDBGain);
        playing_ = playout;
    } else if (playout) {
        UBP_MEDIA_SDK_INFO("unmute speaker");
        SetPlaybackGainDB(this->gain_);
        playing_ = playout;
    } else {
        UBP_MEDIA_SDK_ERROR("speaker state mismatch: current playout is " << playing_);
        UBP_MEDIA_SDK_ERROR("and request change it to " << playout);
    }

    return;
}

// 单个呼叫的麦克风静音控制
bool VoiceChannelMS2::SetSend(bool send)
{
    MSAudioMixerCtl ctl;

    if (this->audio_stream_ == NULL) {
        UBP_MEDIA_SDK_ERROR("audio stream doesn't exist");
        return false;
    }

    sending_ = send;

    if (this->recording_ == true) {
        ctl.pin = 0;
        ctl.param.active = send;
        ms_filter_call_method(this->audio_stream_->recorder_mixer, MS_AUDIO_MIXER_SET_ACTIVE, &ctl);
        UBP_MEDIA_SDK_INFO("set voice channel recorder_mixer mic mute to " << !sending_);
    }

    audio_stream_mute_rtp(this->audio_stream_, !sending_);
    UBP_MEDIA_SDK_INFO("set voice channel mic mute to " << !sending_);

    return true;
}

void VoiceChannelMS2::StartRing(bool /* bIncomingCall */)
{
    // not implemented
}

void VoiceChannelMS2::StopRing()
{
    if (ring_stream_) {
        ring_stop(ring_stream_);
        ring_stream_ = 0;
    }
}
void VoiceChannelMS2::AudioChannelStopNATProbeCallBack(void *session)
{
    try {
        if (session == NULL) {
            UBP_MEDIA_SDK_ERROR("VideoChannelStopNATProbeCallBack session is NULL.");
        }
        VoiceChannelMS2 *theChannel = reinterpret_cast<VoiceChannelMS2 *>(session);
        if (theChannel == NULL) {
            return;
        }
        theChannel->stopAudio_NAT_probe();
        return;
    } catch (...) {
        UBP_MEDIA_SDK_FATAL("VideoChannelStopNATProbeCallBack exception!");
    }
}

void VoiceChannelMS2::registerErrorCallback(AudioStopCallback callback, int id)
{
    stopCallback = callback;
    callbackId = id;
}

void VoiceChannelMS2::closeRtpCheck()
{
    close_check_nodata_connect(audio_stream_->rtprecv);
}

void VoiceChannelMS2::AudioChannelStopCallback(void *session)
{
    try {
        if (session == NULL) {
            UBP_MEDIA_SDK_ERROR("AudioChannelStopCallback session is NULL.");
        }
        VoiceChannelMS2 *theChannel = reinterpret_cast<VoiceChannelMS2 *>(session);
        if (theChannel == NULL) {
            UBP_MEDIA_SDK_ERROR("AudioChannelStopCallback theChannel is NULL.");
            return;
        }

        if (theChannel->stopCallback == NULL) {
            UBP_MEDIA_SDK_ERROR("AudioChannelStopCallback stopCallback is NULL.");
            return;
        }

        theChannel->stopCallback(theChannel->rid, theChannel->callbackId);
        return;
    } catch (...) {
        UBP_MEDIA_SDK_FATAL("AudioChannelStopCallback exception!");
    }
}

void VoiceChannelMS2::stopAudio_NAT_probe()
{
    if (natProbeThread != NULL) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::stopAudio_NAT_probe wait natProbeThread");
        if (natMutex != NULL) {
            SetEvent(natMutex);
        }
        // V1121.09(P1-7): wait and reclaim the NAT probe thread handle (per-round leak)
        ms_thread_join(natProbeThread, NULL);
        natProbeThread = NULL;
        if (natMutex != NULL) {
            CloseHandle(natMutex);
            natMutex = NULL;
        }
    }
}

void VoiceChannelMS2::setForeverSendNat(bool value)
{
    foreverSendNat = value;
}

int VoiceChannelMS2::sendAudio_probePacket(unsigned int SSRC, int send_probepacket_num, int gap_time)
{
    packetSSRC = SSRC;
    probePacketNum = send_probepacket_num;
    gapTime = gap_time;

    if (natProbeThread != NULL) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendAudio_probePacket natProbeThread is not null");
        return -1;
    }

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendAudio_probePacket for NAT");
    natMutex = CreateEvent(NULL, FALSE, FALSE, NULL);
    ms_thread_create(&natProbeThread, NULL, sendprobePacket, (void *)this);
    return 0;
}

void *VoiceChannelMS2::sendprobePacket(void *instance)
{
    VoiceChannelMS2 *voicechannel = (VoiceChannelMS2 *)instance;

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendprobePacket enter");

    if (voicechannel == NULL) {
        UBP_MEDIA_SDK_INFO("Voice channel is NULL");
        return NULL;
    }

    RtpSession *session = voicechannel->audio_stream_->session;
    int num = 0;
    while (voicechannel->foreverSendNat || num < voicechannel->probePacketNum) {
        // create a probe packet
        mblk_t *packet = rtp_session_create_nat_probe_packet(session, voicechannel->packetSSRC);

        // send data without applying module
        int ret = rtp_session_data_send(session, packet);
        session->snd.ssrc = voicechannel->packetSSRC;
        rtp_session_send_rtcp_nat_probe_packet(session);

        // condition wait
        if (0 == ::WaitForSingleObject(voicechannel->natMutex, voicechannel->gapTime)) {
            UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendprobePacket waken");
            break;
        }
        num++;
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendprobePacket num=" << num);
    }
    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::sendprobePacket exit");
    return NULL;
}


void *VoiceChannelMS2::detectAudioInFunc(void *instance)
{
    VoiceChannelMS2 *voicechannel = (VoiceChannelMS2 *)instance;
    MSSndCard *captcard = NULL;
    unsigned nInDevices = 0;

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioInFunc enter");

    if (voicechannel == NULL) {
        UBP_MEDIA_SDK_INFO("Voice channel is NULL");
        return NULL;
    }

    while (1) {
        if (::WaitForSingleObject(voicechannel->audioInMutex, 1000 * 1000) == 0) {
            UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioInFunc waken");
            break;
        }

        nInDevices = waveInGetNumDevs();
        if (nInDevices > 0) {
            MSSndCardManager &mmscardmanager = voicechannel->GetSoundCardManger()->GetCaptureMSSndCardManager();
            ms_snd_card_manager_reload(&mmscardmanager);
            if (voicechannel->mMicId.empty()) {
                captcard = voicechannel->GetSoundCardManger()->GetCaptureCard(NULL);
            } else {
                captcard = voicechannel->GetSoundCardManger()->GetCaptureCard(voicechannel->mMicId.c_str());
            }
            if (captcard != NULL) {
                UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioInFunc found");
                audio_stream_new_reader(voicechannel->GetAudioStream(), captcard);
                break;
            }
        }
    }
    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioInFunc exit");
    return NULL;
}

void *VoiceChannelMS2::detectAudioOutFunc(void *instance)
{
    VoiceChannelMS2 *voicechannel = (VoiceChannelMS2 *)instance;
    MSSndCard *playcard = NULL;
    unsigned nOutDevices = 0;

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioOutFunc enter");

    if (voicechannel == NULL) {
        UBP_MEDIA_SDK_INFO("Voice channel is NULL");
        return NULL;
    }

    while (1) {
        if (::WaitForSingleObject(voicechannel->audioOutMutex, 1000 * 1000) == 0) {
            UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioOutFunc waken");
            break;
        }

        nOutDevices = waveOutGetNumDevs();
        if (nOutDevices > 0) {
            MSSndCardManager &mmscardmanager = voicechannel->GetSoundCardManger()->GetPlaybackMSSndCardManager();
            ms_snd_card_manager_reload(&mmscardmanager);
            if (voicechannel->mSpeakerId.empty()) {
                playcard = voicechannel->GetSoundCardManger()->GetPlaybackCard(NULL);
            } else {
                playcard = voicechannel->GetSoundCardManger()->GetPlaybackCard(voicechannel->mSpeakerId.c_str());
            }
            if (playcard != NULL) {
                UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioOutFunc found");
                audio_stream_new_writer(voicechannel->GetAudioStream(), playcard);
                break;
            }
        }
    }
    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::detectAudioOutFunc exit");
    return NULL;
}
bool VoiceChannelMS2::ChangeSpeaker(const char *speaker_id)
{
    MutexLocker lock(devMutex);

    UBP_MEDIA_SDK_INFO("ChangeSpeaker " << speaker_id);

    if (this->audio_stream_ == NULL)
        return false;

    if (audioOutThread != NULL) {
        if (speaker_id == NULL)
            mSpeakerId.clear();
        else
            mSpeakerId.assign(speaker_id);

        return true;
    }

    manager->ReloadPlaybackManager();
    MSSndCard *playcard = manager->GetPlaybackCard(speaker_id);

    if (playcard == NULL)
        return false;

    if (audio_stream_change_writer(this->audio_stream_, playcard)) {
        if (speaker_id == NULL)
            mSpeakerId.clear();
        else
            mSpeakerId.assign(speaker_id);

        return true;
    }

    return false;
}

bool VoiceChannelMS2::ChangeMic(const char *mic_id)
{
    MutexLocker lock(devMutex);

    UBP_MEDIA_SDK_INFO("ChangeMic " << mic_id);

    if (this->audio_stream_ == NULL)
        return false;

    if (audioInThread != NULL) {
        if (mic_id == NULL)
            mMicId.clear();
        else
            mMicId.assign(mic_id);

        return true;
    }

    manager->ReloadCaptureManager();
    MSSndCard *captcard = manager->GetCaptureCard(mic_id);

    if (captcard == NULL)
        return false;

    if (audio_stream_change_reader(this->audio_stream_, captcard)) {
        if (mic_id == NULL)
            mMicId.clear();
        else
            mMicId.assign(mic_id);

        return true;
    }

    return false;
}

/*
建立媒体面; 返回 0 表示成功， 非零代表失败
*/
int VoiceChannelMS2::BuildAudio(int local_port, const char *remote_ip, int remote_port, int payload, const char *fmtp,
    int jitter, bool ec, int bitrate, mediaSrtpKey *srtpKey, int pattern_jitter, const char *local_ip,
    const char *speaker_id, const char *mic_id, bool isEncryptAudio, int encType, int index, uint64_t kmcSessionId)
{
    // 保存媒体面参数，供静音切换时使用

    if (local_ip == NULL) {
        UBP_MEDIA_SDK_ERROR("BuildAudio local_ip is NULL");
        return 1;
    }

    if (remote_ip == NULL) {
        UBP_MEDIA_SDK_ERROR("BuildAudio remote_ip is NULL");
        return 1;
    }

    if (speaker_id != NULL) {
        mSpeakerId.assign(speaker_id);
    }

    if (mic_id != NULL) {
        mMicId.assign(mic_id);
    }

    pt_ = payload;

    ec_ = ec;

    // ===== 加密模式分支处理（在创建 audio stream 之前设置标志） =====
    m_useKmcEncryption = false;
    m_kmcSessionId = 0;
    m_kmcModule = nullptr;

    if (encType == ENCRYPTION_GETKEY_FROMKMC) {
        // === KMC 应用层加密模式 ===
        m_useKmcEncryption = true;
        m_kmcSessionId = kmcSessionId;
        UBP_MEDIA_SDK_INFO("BuildAudio: KMC encryption mode, sessionId=" << m_kmcSessionId);
    } else if (encType == ENCRYPTION_GETKEY_FROMLOCAL) {
        // === 现有 SRTP 传输层加密模式（不变） ===
        UBP_MEDIA_SDK_INFO("BuildAudio: SRTP encryption mode");
    } else {
    	// === 无加密模式 ===
        UBP_MEDIA_SDK_INFO("BuildAudio: no encryption");
    }

    PayloadType *pt = NULL;
    m_profile = rtp_profile_clone_full(&av_profile);
    if (m_profile == NULL) {
        return 1;
    }

    // OrtpEvQueue * q = ortp_ev_queue_new();
    AudioStream *audio = NULL;
    RtpSession *session = NULL;

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::BuildAudio payload=" << payload);

    pt = rtp_profile_get_payload(m_profile, payload);
    if (pt == NULL) {
        UBP_MEDIA_SDK_ERROR("NULL payload error!");
        return 1;
    }
    if (fmtp != NULL)
        payload_type_set_send_fmtp(pt, fmtp);
    if (bitrate > 0) {
        pt->normal_bitrate = bitrate;
        UBP_MEDIA_SDK_INFO("set bitrate in media sdk: " << bitrate);
    }

    if (pt->type != PAYLOAD_VIDEO) {
        if (local_ip == NULL) {
            audio = audio_stream_new(local_port, false);
        } else {
            UBP_MEDIA_SDK_INFO("BuildAudio:new audio stream with audio_stream_new_with_ip!"
                << "IP:" << local_ip << ","
                << "port = " << local_port << " B");
            audio = audio_stream_new_with_ip(local_ip, local_port);
            UBP_MEDIA_SDK_INFO("BuildAudio:new audio stream with audio_stream_new_with_ip E");
        }

        pattern_jitter = lp_config_get_int(get_cfg(), "dcconf", "audio_pattern_jitter", 1);
        if (audio) {
            _pre_configure_audio_stream(get_cfg(), audio, pattern_jitter);
        }


        // KMC 加密模式下不设置 srtpKey（不使用 libsrtp 传输层加密）
        if (srtpKey && !m_useKmcEncryption) {
            UBP_SAFE_MEMCPY_S(&audio->srtpKey, srtpKey, sizeof(mediaSrtpKey));
            // clear audio srtpkey
            UBP_SAFE_MEMSET_S(&srtpKey->audioRecv, 0, sizeof(SalSrtpCryptoAlgo));
            UBP_SAFE_MEMSET_S(&srtpKey->audioSend, 0, sizeof(SalSrtpCryptoAlgo));
        }

        if (manager == NULL) {
            manager = new SoundCardManager();
        } else {
            manager->ReloadCardManager();
        }

        MSSndCard *captcard = manager->GetCaptureCard(mic_id);
        MSSndCard *playcard = manager->GetPlaybackCard(speaker_id);

        int ret = audio_stream_start_full(audio, m_profile, remote_ip, remote_port, remote_port + 1, payload, jitter,
            NULL, NULL, playcard, captcard, ec);

        if (ret == 0) {
            _post_configure_audio_stream(audio, get_cfg(), false);
            session = audio->session;
            this->audio_stream_ = audio;
            this->gain_ = GetPlaybackGainDB();

            if (captcard == NULL && audioInThread == NULL) {
                audioInMutex = CreateEvent(NULL, FALSE, FALSE, NULL);
                ms_thread_create(&audioInThread, NULL, detectAudioInFunc, (void *)this);
            }

            if (playcard == NULL && audioOutThread == NULL) {
                audioOutMutex = CreateEvent(NULL, FALSE, FALSE, NULL);
                ms_thread_create(&audioOutThread, NULL, detectAudioOutFunc, (void *)this);
            }
            SetAudioParams(pattern_jitter);

            // === KMC 加密模式下，注册 KMC 模块到 RtpSession ===
            if (m_useKmcEncryption && session && m_kmcSessionId > 0) {
                RegisterKmcModule(session);
            }
        } else {
            UBP_MEDIA_SDK_ERROR("audio_stream_start error!");
            return 1;
        }
        ms_filter_call_method(audio->rtprecv, MS_RTPRECV_FILTER_SET_VIDEOSTOP_CALLBACK_FUN, AudioChannelStopCallback);
        ms_filter_call_method(audio->rtprecv, MS_RTPRECV_FILTER_SET_VIDEOSTOP_INFO, (void *)this);
        ms_filter_call_method(audio->rtprecv, MS_RTPRECV_FILTER_SET_STOPPROBENAT_CALLBACK_FUN,
            AudioChannelStopNATProbeCallBack);
        ms_filter_call_method(audio->rtprecv, MS_RTPRECV_FILTER_SET_STOPPROBENAT_INFO, (void *)this);
        ms_filter_call_method(audio->rtprecv, MS_RTPRECV_FILTER_SET_ISDN, (void *)&rid);
        switch (pt_) {
            case 0:
            case 8:
            case 114:
            case 116:{
                ms_filter_call_method(audio->decoder, MS_DECODER_MEDIA_DATA_CALLBACK_FUN, mediaDataCallbakFuncPtr);
                ms_filter_call_method(audio->encoder, MS_DECODER_MEDIA_DATA_CALLBACK_FUN, mediaDataCallbakFuncPtr);
                ms_filter_call_method(audio->soundread, MS_DECODER_MEDIA_DATA_CALLBACK_FUN, mediaDataCallbakFuncPtr);
                ms_filter_call_method(audio->soundwrite, MS_DECODER_MEDIA_DATA_CALLBACK_FUN, mediaDataCallbakFuncPtr);
                break;
            }
            default: {
                break;
            }
        }
    } else {
        UBP_MEDIA_SDK_ERROR("codec select error!");
        return 1;
    }


    // rtp_session_register_event_queue(session, q);


    UBP_MEDIA_SDK_INFO("PERF:[STS]:[" << this->rid << "]:[BuildAudio successfully]");
    return 0;
}

void VoiceChannelMS2::SetNotifyFunc2Upper(MSFilterNotifyFunc2Upper funcPtr)
{
    mMSFilterNotifyFunc = funcPtr;
}

void VoiceChannelMS2::SetCidAndWsId(int cid, int wsId) {
    m_cid = cid;
    m_wsid = wsId;

}

void VoiceChannelMS2::setGroupNumber(const std::string &number)
{
  mGroupNumber = number;
}

std::string VoiceChannelMS2::getGroupNumber()
{
    return mGroupNumber;
}

int VoiceChannelMS2::BuildAudoBroadcast(StruAudioInputData &struAudioInputData)
{
    int ret = 0;
    if (struAudioInputData.local_ip == NULL) {
        UBP_MEDIA_SDK_ERROR("BuildAudio local_ip is NULL");
        return 1;
    }

    if (struAudioInputData.remote_ip == NULL) {
        UBP_MEDIA_SDK_ERROR("BuildAudio remote_ip is NULL");
        return 1;
    }


    PayloadType *pt = NULL;
    m_profile = rtp_profile_clone_full(&av_profile);
    if (m_profile == NULL) {
        UBP_MEDIA_SDK_ERROR("RtpProfile rtp_profile_clone_full get null");
        return 1;
    }

    pt = rtp_profile_get_payload(m_profile, struAudioInputData.payload);
    if (pt == NULL) {
        UBP_MEDIA_SDK_ERROR("NULL payload error!");
        return 1;
    }

    if (struAudioInputData.fmtp != NULL) {
        payload_type_set_send_fmtp(pt, struAudioInputData.fmtp);
    }

    AudioStream *audio = NULL;
    if (struAudioInputData.local_ip == NULL) {
        audio = audio_stream_send_wave_new(struAudioInputData.local_port, false);
    } else {
        UBP_MEDIA_SDK_INFO("BuildAudio:new audio stream with audio_stream_new_with_ip !"
            << ",IP:" << struAudioInputData.local_ip << ","
            << "port = " << struAudioInputData.local_port << " B");
        audio = audio_stream_new_with_ip(struAudioInputData.local_ip, struAudioInputData.local_port);
        UBP_MEDIA_SDK_INFO("BuildAudio:new audio stream with audio_stream_new_with_ip E");
    }

    if (struAudioInputData.srtpKey) {
        UBP_SAFE_MEMCPY_S(&audio->srtpKey, struAudioInputData.srtpKey, sizeof(mediaSrtpKey));
        UBP_SAFE_MEMSET_S(&struAudioInputData.srtpKey->audioRecv, 0, sizeof(SalSrtpCryptoAlgo));
        UBP_SAFE_MEMSET_S(&struAudioInputData.srtpKey->audioSend, 0, sizeof(SalSrtpCryptoAlgo));
    }

    StruAudioSendWave struAudioSendWave = { struAudioInputData.remote_ip,
                                            struAudioInputData.remote_port,
                                            struAudioInputData.remote_port + 1,
                                            struAudioInputData.payload,
                                            NULL,
                                            NULL };
    StruAudioBufferData struAudioBufferData = { 0 };

    // 设置 mediastream2 通知上层 播放完成 的回调函数
    audio->notify_func = mMSFilterNotifyFunc;
    audio->cid = m_cid;
    audio->ws_id = m_wsid;
    if (NULL != struAudioInputData.audioFile) {
        UBP_MEDIA_SDK_INFO("BuildAudoBroadcast audioFile: " << struAudioInputData.audioFile);
        struAudioSendWave.infile = struAudioInputData.audioFile;
        ret = audio_stream_send_wave_ex1(audio, m_profile, struAudioSendWave);
    } else if (NULL != struAudioInputData.audioBufferData) {
        struAudioBufferData.audioBuffer = struAudioInputData.audioBufferData;
        struAudioBufferData.totalLength = struAudioInputData.audioBufferLength;
        struAudioSendWave.pAudioBufferData = &struAudioBufferData;
        ret = audio_stream_send_wave_ex1(audio, m_profile, struAudioSendWave);
    }

    if (ret == 0) {
        this->audio_stream_ = audio;
    }

    isBroadcast = true;

    UBP_MEDIA_SDK_INFO("PERF:[STS]:[" << this->rid << "]:[BuildAudio successfully]");
    return ret;
}

void VoiceChannelMS2::CancelAudoBroadcast()
{
    MutexLocker lock(devMutex);

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::cancelAudoBroadcast");

    stopAudio_NAT_probe();

    if (audio_stream_ != NULL) {
        audio_stream_stop_send_wave(audio_stream_);
        audio_stream_ = NULL;
    } else {
        UBP_MEDIA_SDK_WARN("VoiceChannelMS2::TeardownAudio audiostream is NULL");
    }

    if (m_profile != NULL) {
        rtp_profile_destroy(this->m_profile);
        this->m_profile = NULL;
    }

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::TeardownAudio E");
}

void VoiceChannelMS2::TeardownAudio()
{
    MutexLocker lock(devMutex);

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::TeardownAudio");

    amrAudioRecordStop();

    // DTS2016092100038 signal send probe packet to exit
    stopAudio_NAT_probe();

    if (audioInThread != NULL) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::TeardownAudio wait audioInThread");
        if (audioInMutex != NULL) {
            SetEvent(audioInMutex);
        }
        // V1121.09(P1-7): wait and reclaim the detect thread handle (per-round leak)
        ms_thread_join(audioInThread, NULL);
        audioInThread = NULL;
        if (audioInMutex != NULL) {
            CloseHandle(audioInMutex);
            audioInMutex = NULL;
        }
    }

    if (audioOutThread != NULL) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::TeardownAudio wait audioOutThread");
        if (audioOutMutex != NULL) {
            SetEvent(audioOutMutex);
        }
        ms_thread_join(audioOutThread, NULL);
        audioOutThread = NULL;
        if (audioOutMutex != NULL) {
            CloseHandle(audioOutMutex);
            audioOutMutex = NULL;
        }
    }

    rtp_session_signal_disconnect_by_callback(GetAudioStream()->session, TELEPHONE_EVENT_SIGNAL,
        VoiceChannelMS2::AudioChannelRtpCallback);

    // === 新增：先移除 KMC 模块，再停止流 ===
    if (m_kmcModule && audio_stream_) {
        UnregisterKmcModule(audio_stream_->session);
    }

    if (audio_stream_ != NULL) {
        audio_stream_stop(audio_stream_);
        audio_stream_ = NULL;
    } else {
        UBP_MEDIA_SDK_WARN("VoiceChannelMS2::TeardownAudio audiostream is NULL");
    }

    if (m_profile != NULL) {
        rtp_profile_destroy(this->m_profile);
        this->m_profile = NULL;
    }

    /* added by tanghailang */
    if (manager != NULL) {
        delete manager;
        manager = NULL;
    }

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::TeardownAudio E");
}

/*
配置语音的MIC， SPEAKER， RECORDER 控制
调用者根据工作模式和呼叫类型来决定音频媒体RTP的方向
*/
void VoiceChannelMS2::UserConfigAudio(bool send_, bool play_) // DTS2013052103997, 此处send, play 顺序不能搞错
{
    UBP_MEDIA_SDK_INFO("playing is set to " << play_);
    UBP_MEDIA_SDK_INFO("sending is set to " << send_);
    /* 若AMR编码为4.75k,需要将RTP报文协议中的编码类型由入参115改为114，保证无论是4.75k还是12.2k,
    在RTP报文中都是统一的Payload type: DynamicRTP-Type-114 (114) */
    if (AMR_PAYLOAD_TYPE_475 == pt_) {
        rtp_session_set_payload_type(GetAudioStream()->session, AMR_PAYLOAD_TYPE);
    }
    SetSend(send_);
    SetPlayout(play_);
  
    ms_filter_set_notify_callback(GetAudioStream()->soundread, (MSFilterNotifyFunc)MSFilterNotifyFunc_SoundReader, (void *)this);
    rtp_session_signal_connect(audio_stream_->session, TELEPHONE_EVENT_SIGNAL, (RtpCallback)AudioChannelRtpCallback, (uintptr_t)this);
    rtp_session_set_ssrc_changed_threshold(GetAudioStream()->session, 1);
    rtp_session_set_time_jump_limit(GetAudioStream()->session, 1000);
}

void VoiceChannelMS2::AttachMIC()
{
    SetSend(true);
}

void VoiceChannelMS2::DetachMIC()
{    
    SetSend(false);  
}

/**
* Allow to control play level before entering sound card:
gaindb: gain in db; 0 means no gain
*
* */
void VoiceChannelMS2::SetPlaybackGainDB(float gaindb)
{
    float gain = gaindb;
    AudioStream *st = this->audio_stream_;

    if (st->volrecv) {
        ms_filter_call_method(st->volrecv, MS_VOLUME_SET_DB_GAIN, &gain);
    } else
        UBP_MEDIA_SDK_WARN("Could not apply gain: gain control wasn't activated.");
}

float VoiceChannelMS2::GetPlaybackGainDB()
{
    float gain = 0;
    AudioStream *st = this->audio_stream_;

    if (st->volrecv) {
        ms_filter_call_method(st->volrecv, MS_VOLUME_GET_GAIN, &gain); /* modified by tanghailang */
        // gain = log10(gain) * 10;  // MAX_VOL_GAIN_DB-MIN_VOL_GAIN_DB
        return gain;
    } else {
        UBP_MEDIA_SDK_WARN("Could not apply gain: gain control wasn't activated.");
        return 0;
    }
}

int VoiceChannelMS2::BuildAudioRecording(int local_port, const char *remote_ip, int remote_port, int payload,
    const char *fmtp, int jitter, bool ec, int bitrate, std::string filepath, mediaSrtpKey *srtpKey, int pattern_jitter,
    const char *local_ip, const char *speaker_id, const char *mic_id, bool isEncAudio, int enctype, int index)
{
    int result = 0;

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::BuildAudioRecording B");
    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::BuildAudioRecording filepath = " << (char *)filepath.c_str());

    result = BuildAudio(local_port, remote_ip, remote_port, payload, fmtp, jitter, ec, bitrate, srtpKey, pattern_jitter,
        local_ip, speaker_id, mic_id);
    if (result != 0) {
        UBP_MEDIA_SDK_INFO("VoiceChannelMS2::BuildAudioRecording start BuildAudio failed");
        return 1;
    }

    if (!filepath.empty()) {
        recording_ = true;
        audio_stream_mixed_record_open(this->audio_stream_, filepath.c_str());
        int ret = audio_stream_mixed_record_start(this->audio_stream_);
        if (ret != 0) {
            UBP_MEDIA_SDK_INFO("VoiceChannelMS2::SetRecord record start failed");
            return 1;
        }
        UserConfigAudio(this->sending_, this->playing_);
    }

    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::BuildAudioRecording successfully");
    return 0;
}

/*
修改媒体面 : 本地录音与停止录音
返回 0 表示成功， 非零代表失败
*/
int VoiceChannelMS2::UpdateAudio_StartRecord(std::string filepath)
{
    return 0;
}


int VoiceChannelMS2::UpdateAudio_StopRecord()
{
    return 0;
}

int VoiceChannelMS2::Send_DTMF(char dtmf)
{
    return audio_stream_send_dtmf(this->audio_stream_, dtmf);
}

void VoiceChannelMS2::audioCallHold()
{
    if (!isHoldCalled) {
        audio_stream_stop_audio(audio_stream_);
        isHoldCalled = true;
    }
}

void VoiceChannelMS2::audioCallUnhold()
{
    if (isHoldCalled) {
        audio_stream_recover_audio(audio_stream_);
        isHoldCalled = false;
    }
}
/*
"telephone_event": DTMF telephone event
"network_error" : a network error happened on a socket. Arguments of the callback functions are
a const char * explaining the error, an int errno error code and the user_data as usual.
*/
void VoiceChannelMS2::AudioChannelRtpCallback(struct _RtpSession *session, ...) {}
// AudioReader 的 callback 处理函数，当前处理MIC恢复时重置SSRC
void VoiceChannelMS2::MSFilterNotifyFunc_SoundReader(void *userdata, unsigned int id, void *arg)
{
    if (id == MS_FILE_SNDCARD_MIC_PLUGIN) {
        AudioStream *as = ((VoiceChannelMS2 *)userdata)->audio_stream_;
        UBP_MEDIA_SDK_INFO("Voice channel SSRC to be changed due to MIC recover.");
        RtpSession *ses = as->session;
        // 产生一个新的SSRC并设置到RtpSession中去, fix DTS2014083003533
        rtp_session_set_ssrc(ses, ortp_random());
    }
}

/* begin added by tanghailang */
SoundCardManager::SoundCardManager()
{
    MSSndCardManager *manager = ms_snd_card_manager_get();
    MSList *elem = NULL;

    playbackManager.cards = NULL;
    playbackManager.descs = NULL;

    captureManager.cards = NULL;
    captureManager.descs = NULL;

    if (manager != NULL) {
        for (elem = manager->descs; elem != NULL; elem = elem->next) {
            playbackManager.descs = ms_list_append(playbackManager.descs, (MSSndCardDesc *)elem->data);
            captureManager.descs = ms_list_append(captureManager.descs, (MSSndCardDesc *)elem->data);
        }

        ms_snd_card_manager_reload(&playbackManager);
        ms_snd_card_manager_reload(&captureManager);
    }
}

SoundCardManager::~SoundCardManager()
{
    MSList *elem;
    for (elem = playbackManager.descs; elem != NULL; elem = elem->next) {
        MSSndCardDesc *desc = (MSSndCardDesc *)elem->data;
        if (desc->unload != NULL) {
            desc->unload(&playbackManager);
        }
    }

    ms_list_for_each(playbackManager.cards, (void (*)(void *))ms_snd_card_destroy);
    ms_list_free(playbackManager.cards);
    ms_list_free(playbackManager.descs);


    for (elem = captureManager.descs; elem != NULL; elem = elem->next) {
        MSSndCardDesc *desc = (MSSndCardDesc *)elem->data;
        if (desc->unload != NULL) {
            desc->unload(&captureManager);
        }
    }

    ms_list_for_each(captureManager.cards, (void (*)(void *))ms_snd_card_destroy);
    ms_list_free(captureManager.cards);
    ms_list_free(captureManager.descs);
}

void SoundCardManager::ReloadCardManager()
{
    ReloadPlaybackManager();
    ReloadCaptureManager();
}

void SoundCardManager::ReloadPlaybackManager()
{
    ms_snd_card_manager_reload(&playbackManager);
}

void SoundCardManager::ReloadCaptureManager()
{
    ms_snd_card_manager_reload(&captureManager);
}

MSSndCard *SoundCardManager::GetDefaultCaptureCard()
{
    return ms_snd_card_manager_get_default_capture_card(&captureManager);
}

MSSndCard *SoundCardManager::GetPlaybackCard(const char *speaker_id)
{
    MSSndCard *card;
    if (speaker_id == NULL) {
        card = ms_snd_card_manager_get_default_playback_card(&playbackManager);
        if (card != NULL) {
            card->capabilities |= MS_SND_CARD_CAP_DEFAULT;
        }
    } else {
        card = ms_snd_card_manager_get_card(&playbackManager, speaker_id);
        if (card != NULL) {
            card->capabilities &= ~MS_SND_CARD_CAP_DEFAULT;
        }
    }
    return card;
}

MSSndCard *SoundCardManager::GetCaptureCard(const char *mic_id)
{
    MSSndCard *card;
    if (mic_id == NULL) {
        card = ms_snd_card_manager_get_default_capture_card(&captureManager);
        if (card != NULL) {
            card->capabilities |= MS_SND_CARD_CAP_DEFAULT;
        }
    } else {
        card = ms_snd_card_manager_get_card(&captureManager, mic_id);
        if (card != NULL) {
            card->capabilities &= ~MS_SND_CARD_CAP_DEFAULT;
        }
    }
    return card;
}

const int OPEN_MUTE = 1;
const int CLOSE_MUTE = 0;
#include "recordAPI.h"

static void ChannelFrameCallback(FrameData *data, RtpRecvDataCallBackSession *session_info)
{
    SaveFrame((void *)data, (void *)session_info);
}

bool VoiceChannelMS2::VideoDailAudioRecordStart(RtpRecvDataCallBackSession *sessionInfo)
{
    if (sessionInfo == NULL) {
        UBP_MEDIA_SDK_ERROR(" VoiceChannelMS2::ConfigVideoDailRecord sessionInfo == NULL");
        return false;
    }

    AudioStream *audioStream = this->audio_stream_;
    if (!audioStream) {
        UBP_MEDIA_SDK_ERROR("VoiceChannelMS2::ConfigRecord:vs is null");
        return false;
    }

    ms_filter_call_method(audioStream->amrMixerReocrder, MS_AMR_MIXER_SET_FRMAE_CALLBACK_FUN, ChannelFrameCallback);
    ms_filter_call_method(audioStream->amrMixerReocrder, MS_AMR_MIXER_SET_FRMAE_CALLBACK_SESSION_INFO, sessionInfo);
    int pin = OPEN_MUTE;
    ms_filter_call_method(audioStream->recv_tee, MS_TEE_UNMUTE, &pin);
    ms_filter_call_method(audioStream->send_tee, MS_TEE_UNMUTE, &pin);
    return true;
}

const int UNVALID_VALUE = -1;
bool VoiceChannelMS2::VideoDailAudioRecordStop()
{
    AudioStream *audioStream = this->audio_stream_;
    if (!audioStream) {
        UBP_MEDIA_SDK_ERROR("VoiceChannelMS2::VideoDailAudioRecordStop:audioStream is null");
        return false;
    }

    RtpRecvDataCallBackSession info;
    info.media_type = UNVALID_VALUE;
    info.session_id = UNVALID_VALUE;
    info.stream_id = UNVALID_VALUE;

    ms_filter_call_method(audioStream->amrMixerReocrder, MS_AMR_MIXER_SET_FRMAE_CALLBACK_SESSION_INFO, &info);
    ms_filter_call_method(audioStream->amrMixerReocrder, MS_AMR_MIXER_SET_FRMAE_CALLBACK_FUN, NULL);

    int pin = CLOSE_MUTE;
    ms_filter_call_method(audioStream->recv_tee, MS_TEE_UNMUTE, &pin);
    ms_filter_call_method(audioStream->send_tee, MS_TEE_UNMUTE, &pin);
}

// 1103_20130129_160335xxx.wav
std::string VoiceChannelMS2::GetAudioBasename(const int type)
{
    time_t rawtime;
    struct tm *timeinfo;
    time(&rawtime);
    timeinfo = localtime(&rawtime);
    if (NULL == timeinfo) {
        UBP_MEDIA_SDK_ERROR("UIOperation_RecordStart generateRecFile4Audio localtime return NULL");
        return "";
    }

    char buffer[80] = { 0 };
    strftime(buffer, 80, "%Y%m%d_%H%M%S", timeinfo);
    std::string dateStr = std::string(buffer);

    std::string uiMilliSeconds = GetMillitm();

    std::string strFileDir("");
    
    // tyep 0 语音点呼 ,1 语音组呼
    switch (type) {
        case 0: {
            strFileDir.append(std::to_string(peerId));
            strFileDir.append("_");
            strFileDir.append(std::to_string(userId));
            strFileDir.append("_");
            break;
        }
        case 1: {
            strFileDir.append(mGroupNumber);
            strFileDir.append("_");
            break;
        }
        default:
            break;
    }

    strFileDir.append(dateStr);
    strFileDir.append(uiMilliSeconds.substr(uiMilliSeconds.length() - 3, 3));
    strFileDir.append(".wav");

    return strFileDir;
}

// "./rec/2461/1103_20130129_160335xxx.wav";
std::string VoiceChannelMS2::GetAudioRecordFile(std::string &RecFileName, const int type)
{
    wchar_t wCharDirBuf[512];
    std::string recordFile = RecFileName;
    std::string basename = GetAudioBasename(type);

    if (recordFile.empty() || basename.empty()) {
        return "";
    }

    memset(wCharDirBuf, 0, sizeof(wCharDirBuf));
    if (StringUtil::IsTextUTF8(recordFile.c_str(), recordFile.length()) && StringUtil::UTF8ToUnicode(recordFile.c_str(), wCharDirBuf)) {
        CreateDirectoryW(wCharDirBuf, NULL);
        recordFile.append("/");
        recordFile.append(basename);
    }
    else {
        UBP_MEDIA_SDK_INFO("[" << __FUNCTION__ << "] UTF8ToUnicode DirPath is not utf-8.");
        CreateDirectoryA(recordFile.c_str(), NULL);
        recordFile.append("/");
        recordFile.append(basename);
        recordFile = string_To_UTF8(recordFile);
    }
    UBP_MEDIA_SDK_INFO("GetAudioRecordFile: " << recordFile);
    return recordFile;
}


void VoiceChannelMS2::amrAudioRecordStart(std::string audioFile, const int type)
{
    UBP_MEDIA_SDK_INFO("amrAudioRecordStart entere");
    if (this->audio_stream_ == NULL) {
        UBP_MEDIA_SDK_ERROR("audio stream doesn't exist");
        return;
    }
    
    audioFile = GetAudioRecordFile(audioFile, type);
    if (audioFile.empty()) {
        UBP_MEDIA_SDK_ERROR("amrAudioRecordStart audio record file empty!");
        return;
    }

    SetRecord(true, audioFile);
}

void VoiceChannelMS2::amrAudioRecordStop()
{
    UBP_MEDIA_SDK_INFO("amrAudioRecordStop entere");
    SetRecord(false, "");
}

void VoiceChannelMS2::SetUser(MSISDN64 userId, MSISDN64 peerId)
{
    this->userId = userId;
    this->peerId = peerId;
}

void VoiceChannelMS2::GetUser(MSISDN64& userId, MSISDN64& peerId)
{
    peerId = this->peerId;
    userId = this->userId;
}

void VoiceChannelMS2::setMediaDataCallbakFun(MediaDataCallbackFun funcPtr)
{
	UBP_MEDIA_SDK_DEBUG("setAudioMediaDataCallbakFun enter");
    mediaDataCallbakFuncPtr = funcPtr;
}

void VoiceChannelMS2::setMediaDataSwitch(MediaDataParam dataParam, int direction)
{
	UBP_MEDIA_SDK_DEBUG("Enter setAudioMediaDataSwitch enter pt: " << pt_ << " dataType: " << dataParam.dataType);
    if (0 == dataParam.dataType) { // 0: 解码后的数据(PCM)
        switch(direction) {
            case 0: {
                dataParam.isdn = dataParam.directory == 0 ? dataParam.caller : dataParam.callee;
                ms_filter_call_method(audio_stream_->soundwrite, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            case 1: {
                dataParam.isdn = dataParam.directory == 0 ? dataParam.callee : dataParam.caller;
                ms_filter_call_method(audio_stream_->soundread, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            case 2: {
                dataParam.isdn = dataParam.directory == 0 ? dataParam.callee : dataParam.caller;
                ms_filter_call_method(audio_stream_->soundread, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                dataParam.isdn = dataParam.directory == 0 ? dataParam.caller : dataParam.callee;
                ms_filter_call_method(audio_stream_->soundwrite, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            default:{
                return;
            }
        }        
    } else if (1 == dataParam.dataType) { // 1: 封装后的数据(PCMA/PCMU/AMR)
        dataParam.isMediaDataPassthrough = lp_config_get_int(get_cfg(), "video", "isMediaDataPassthrough", 0);        
        switch(direction) {
            case 0: { // 收支持解码器解码前数据
                dataParam.isdn = dataParam.directory == 0 ? dataParam.caller : dataParam.callee;
                ms_filter_call_method(audio_stream_->decoder, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            case 1: {
                dataParam.isdn = dataParam.directory == 0 ? dataParam.callee : dataParam.caller;
                ms_filter_call_method(audio_stream_->encoder, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            case 2: {
                dataParam.isdn = dataParam.directory == 0 ? dataParam.callee : dataParam.caller;
                ms_filter_call_method(audio_stream_->encoder, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                dataParam.isdn = dataParam.directory == 0 ? dataParam.caller : dataParam.callee;
                ms_filter_call_method(audio_stream_->decoder, MS_DECODER_MEDIA_DATA_PARAM, (void *)&dataParam);
                return;
            }
            default:{
                return;
            }
        }
    }
}

// ============================================================================
// KMC 加密模块注册/移除/设置方法（新增）
// ============================================================================

void VoiceChannelMS2::RegisterKmcModule(RtpSession *session)
{
    if (!session) {
        UBP_MEDIA_SDK_ERROR("RegisterKmcModule: session is null, skip");
        return;
    }
    if (m_kmcSessionId == 0) {
        UBP_MEDIA_SDK_WARN("RegisterKmcModule: kmcSessionId is 0, skip (will retry on setKmcSessionId)");
        return;
    }
    if (m_kmcModule) {
        UBP_MEDIA_SDK_WARN("RegisterKmcModule: KMC module already registered");
        return;  // 防止重复注册
    }

    // 创建 KMC 模块并注册到 RtpSession
    m_kmcModule = new KmcRtpModule(m_kmcSessionId, /*isAudio=*/true, "Audio");
    RtpModule *mod = m_kmcModule->GetOrtpModule();
    if (!mod) {
        UBP_MEDIA_SDK_ERROR("RegisterKmcModule: ortp_malloc failed, module allocation error");
        delete m_kmcModule;
        m_kmcModule = nullptr;
        return;
    }
    rtp_session_add_module(session, mod);

    UBP_MEDIA_SDK_INFO("KMC RtpModule registered on audio session, sessionId=" << m_kmcSessionId);
}

void VoiceChannelMS2::UnregisterKmcModule(RtpSession *session)
{
    if (!m_kmcModule || !session) return;

    rtp_session_remove_module(session, "KMC_Encryption");
    // OnDestroy 仅清除 mod->data 指针，不 delete this
    delete m_kmcModule;     // 持有者负责释放
    m_kmcModule = nullptr;

    UBP_MEDIA_SDK_INFO("KMC RtpModule unregistered from audio session");
}

void VoiceChannelMS2::setKmcSessionId(uint64_t sessionId)
{
    m_kmcSessionId = sessionId;
    UBP_MEDIA_SDK_INFO("VoiceChannelMS2::setKmcSessionId: " << sessionId);

    // 如果通道已 Build 但模块尚未注册，则在此触发注册
    if (m_useKmcEncryption && !m_kmcModule && audio_stream_ && sessionId > 0) {
        RegisterKmcModule(audio_stream_->session);
    }
}
