#include "msp_common_def.h"
#include "msp_service_s.h"
#include "msp_service_media.h"
#include "MsgDispatcher.h"
#include "media_util.h"
#include "voicechannel_ms2.h"
#include <algorithm>
#include <cmath>
#include <thread>
#include <chrono>
#include <atomic>
#include <memory>
#include <boost/thread/locks.hpp>
#include "WsManager.h"
#include "RecordAPI.h"
#include "AppContext.h"
#include "mediasdk/yuvframeBuffer.h"
#include "mediasdk/include/media_common.h"     // ENCRYPTION_GETKEY_FROMCENTER / ENCRYPTION_GETKEY_FROMKMC / ENCRYPTION_GETKEY_FROMLOCAL
#include "pushflowplayer.h"
#include "qtwindowplayer.h"
#include "render_player.h"
#include "media_log.h"
#include <windows.h>
#include <pdh.h>
#include <string>
#include <boost/beast/core/detail/base64.hpp>
#include <boost/archive/iterators/base64_from_binary.hpp>
#include <boost/archive/iterators/binary_from_base64.hpp>
#include <boost/archive/iterators/transform_width.hpp>
#include "lpconfig.h"
#include <iostream>
#include <fstream>
#include <vector>
#include <cstdint>
#include <cstdlib>
#include <ctime>
#include <cstdlib>
#include <ctime>
#include <string>

#include "logsrv.h"

#pragma comment(lib, "pdh.lib")

// 生成 32 位随机 SSRC；当信令未携带或携带 0 时使用，避免语音媒体流通道 SSRC 为零 //hwd
static UINT32 GenerateRandomSSRC()
{
    static bool seeded = false;
    if (!seeded) {
        srand((unsigned int)time(NULL));
        seeded = true;
    }
    UINT32 v = (((UINT32)rand() << 16) & 0xFFFF0000) | ((UINT32)rand() & 0x0000FFFF);
    return (v == 0) ? 1 : v;
}

#define MAX_AUDIO_BROADCAST_BUFFER_SIZE 5000000
static const int S_UNIT_CONVERSION_VALUE = 1024;

static std::atomic<double> g_lastSysCpu{ 0.0 };

int globalVolume = 0;
int MspServiceMedia::m_bid = -1;
bool MspServiceMedia::asyncSendIsRuning = false;
std::deque<std::pair<int, uint8_t*>> MspServiceMedia::m_MediaDataDeque;
boost::mutex MspServiceMedia::mutexMediaDataDeque;
boost::mutex MspServiceMedia::s_mediaErrMutex;
std::vector<std::pair<int, int> > MspServiceMedia::s_mediaErrQueue;
bool MspServiceMedia::s_mediaErrThreadStarted = false;
extern BOOL CALLBACK EnumWindowsProc(HWND hwnd, LPARAM lParam);
long long g_caller = 0;

// WAV文件头结构
struct WAVHeader {
	// RIFF块
	char chunkID[4];        // "RIFF"
	uint32_t chunkSize;     // 文件总大小-8
	char format[4];         // "WAVE"

							// fmt子块
	char subchunk1ID[4];    // "fmt "
	uint32_t subchunk1Size; // fmt块大小(16 for PCM)
	uint16_t audioFormat;   // 音频格式(1 for PCM)
	uint16_t numChannels;   // 声道数
	uint32_t sampleRate;    // 采样率
	uint32_t byteRate;      // 每秒字节数
	uint16_t blockAlign;    // 每个样本的字节数
	uint16_t bitsPerSample; // 每样本位数

							// data子块
	char subchunk2ID[4];    // "data"
	uint32_t subchunk2Size; // 数据大小
};

class WAVToPCMConverter {
private:
	WAVHeader header;
	std::vector<int16_t> pcmData; // 存储PCM数据(16位有符号整数)
	std::vector<float> pcmDataFloat; // 存储归一化的PCM数据(-1.0到1.0)

public:
	// 读取WAV文件并提取PCM数据
	bool readWAVFile(const std::string& filename) {
		std::ifstream file(filename, std::ios::binary);
		if (!file.is_open()) {
			MSP_LOG_ERROR << "Unable to open the file: " << filename;
			return false;
		}

		// 读取WAV文件头
		file.read(reinterpret_cast<char*>(&header), sizeof(WAVHeader));

		// 验证文件格式
		if (std::string(header.chunkID, 4) != "RIFF" ||
			std::string(header.format, 4) != "WAVE" ||
			std::string(header.subchunk1ID, 4) != "fmt " ||
			std::string(header.subchunk2ID, 4) != "data") {
			MSP_LOG_ERROR << "Invalid WAV file format.";
			return false;
		}

		// 检查是否为PCM格式
		if (header.audioFormat != 1) {
			MSP_LOG_ERROR << "Only WAV files in PCM format are supported.";
			return false;
		}

		// 检查位深度
		if (header.bitsPerSample != 16) {
			MSP_LOG_ERROR << "Only 16-bit PCM data is supported.";
			return false;
		}

		// 计算样本数量
		size_t sampleCount = header.subchunk2Size / (header.bitsPerSample / 8);
		pcmData.resize(sampleCount);
		pcmDataFloat.resize(sampleCount);

		// 读取PCM数据
		file.read(reinterpret_cast<char*>(pcmData.data()), header.subchunk2Size);

		// 转换为归一化的浮点数格式
		for (size_t i = 0; i < sampleCount; ++i) {
			pcmDataFloat[i] = static_cast<float>(pcmData[i]) / 32768.0f;
		}

		file.close();
		return true;
	}

	// 获取原始PCM数据(16位整数)
	const std::vector<int16_t>& getPCMData() const {
		return pcmData;
	}

	// 获取归一化的PCM数据(浮点数，范围-1.0到1.0)
	const std::vector<float>& getPCMDataFloat() const {
		return pcmDataFloat;
	}

	const uint16_t getChannels() const {
		return header.numChannels;
	}

	const uint32_t getBitsPerSample() const {
		return header.sampleRate;
	}

	// 获取音频信息
    void printAudioInfo() const {
        MSP_LOG_INFO << "=== WAV File Information ===";
        MSP_LOG_INFO << "Channels: " << header.numChannels;
        MSP_LOG_INFO << "Sample Rate: " << header.sampleRate << " Hz";
        MSP_LOG_INFO << "Bit Depth: " << header.bitsPerSample << " bits";
        MSP_LOG_INFO << "Data Size: " << header.subchunk2Size << " bytes";
        MSP_LOG_INFO << "Sample Count: " << pcmData.size();
        MSP_LOG_INFO << "Duration: " << static_cast<double>(pcmData.size()) / header.sampleRate / header.numChannels << " seconds";
    }
    
	// 保存PCM数据到文件(原始二进制)
	bool savePCMToFile(const std::string& filename, bool useFloat = false) const {
		std::ofstream file(filename, std::ios::binary);
		if (!file.is_open()) {
			MSP_LOG_ERROR << "Unable to create the file: " << filename;
			return false;
		}

		if (useFloat) {
			file.write(reinterpret_cast<const char*>(pcmDataFloat.data()),
				pcmDataFloat.size() * sizeof(float));
		}
		else {
			file.write(reinterpret_cast<const char*>(pcmData.data()),
				pcmData.size() * sizeof(int16_t));
		}

		file.close();
		return true;
	}
};

// 示例：处理不同位深度的WAV文件
class AdvancedWAVConverter {
public:
	static std::vector<float> convertToFloatPCM(const std::string& filename) {
		std::ifstream file(filename, std::ios::binary);
		if (!file.is_open()) {
			throw std::runtime_error("Unable to open the file");
		}

		WAVHeader header;
		file.read(reinterpret_cast<char*>(&header), sizeof(WAVHeader));

		// 验证WAV文件
		if (std::string(header.chunkID, 4) != "RIFF" ||
			std::string(header.format, 4) != "WAVE") {
			throw std::runtime_error("Invalid WAV file.");
        }

		std::vector<float> pcmData;
		size_t dataSize = header.subchunk2Size;
		size_t sampleCount = dataSize / (header.bitsPerSample / 8);

		pcmData.resize(sampleCount);

		// 根据位深度处理数据
		switch (header.bitsPerSample) {
            case 8: {
                // 8位无符号PCM (0-255) -> (-1.0到1.0)
                std::vector<uint8_t> rawData(sampleCount);
                file.read(reinterpret_cast<char*>(rawData.data()), dataSize);
                for (size_t i = 0; i < sampleCount; ++i) {
                    pcmData[i] = (static_cast<float>(rawData[i]) - 128.0f) / 128.0f;
                }
                break;
            }
            case 16: {
                // 16位有符号PCM
                std::vector<int16_t> rawData(sampleCount);
                file.read(reinterpret_cast<char*>(rawData.data()), dataSize);
                for (size_t i = 0; i < sampleCount; ++i) {
                    pcmData[i] = static_cast<float>(rawData[i]) / 32768.0f;
                }
                break;
            }
            case 24: {
                // 24位PCM处理
                std::vector<uint8_t> rawData(dataSize);
                file.read(reinterpret_cast<char*>(rawData.data()), dataSize);
                for (size_t i = 0; i < sampleCount; ++i) {
                    int32_t sample = (rawData[i * 3] | (rawData[i * 3 + 1] << 8) |
                        (rawData[i * 3 + 2] << 16));
                    // 符号扩展
                    if (sample & 0x800000) sample |= 0xFF000000;
                    pcmData[i] = static_cast<float>(sample) / 8388608.0f;
                }
                break;
            }
            case 32: {
                // 32位PCM
                std::vector<int32_t> rawData(sampleCount);
                file.read(reinterpret_cast<char*>(rawData.data()), dataSize);
                for (size_t i = 0; i < sampleCount; ++i) {
                    pcmData[i] = static_cast<float>(rawData[i]) / 2147483648.0f;
                }
                break;
            }
            default:
                throw std::runtime_error("Unsupported bit depth.");
		}

		file.close();
		return pcmData;
	}
};

enum class Quality {
	FAST,      // 快速算法，适合实时处理
	MEDIUM,    // 平衡质量和速度
	HIGH       // 高质量，适合离线处理
};

class UniversalPCMConverter {
public:
	// 通用PCM转换：任意采样率N、任意声道数M -> 16K单通道
	static std::vector<int16_t> convertTo16kMono(
		const std::vector<int16_t>& inputPcm,
		int originalSampleRate,
		int originalChannels,
		Quality quality = Quality::MEDIUM) {

		if (inputPcm.empty() || originalSampleRate <= 0 || originalChannels <= 0) {
			MSP_LOG_ERROR << "Error: Invalid input parameter.";
			return {};
		}

		if (inputPcm.size() % originalChannels != 0) {
			MSP_LOG_ERROR << "Error: The PCM data length is not an integer multiple of the number of channels.";
			return {};
		}

		//MSP_LOG_INFO << "输入: " << originalSampleRate << "Hz, "
		//	<< originalChannels << "声道, " << inputPcm.size() << "样本";

		// 步骤1: 多声道 -> 单声道
		std::vector<int16_t> monoPcm = convertToMono(inputPcm, originalChannels);
		//MSP_LOG_INFO << "单声道转换后: " << monoPcm.size() << "样本";

		// 步骤2: 采样率转换 N -> 16000Hz
		std::vector<int16_t> outputPcm = resampleTo16k(monoPcm, originalSampleRate, quality);
		//MSP_LOG_INFO << "重采样后: " << outputPcm.size() << "样本";

		return outputPcm;
	}

private:
	// 多声道转单声道
	static std::vector<int16_t> convertToMono(const std::vector<int16_t>& multiChannel, int channels) {
		if (channels == 1) {
			return multiChannel; // 已经是单声道
		}

		size_t monoSize = multiChannel.size() / channels;
		std::vector<int16_t> mono(monoSize);

		for (size_t i = 0; i < monoSize; ++i) {
			int64_t sum = 0;

			// 对所有声道求和
			for (int ch = 0; ch < channels; ++ch) {
				sum += multiChannel[i * channels + ch];
			}

			// 计算平均值，避免溢出
			mono[i] = static_cast<int16_t>(sum / channels);
		}

		return mono;
	}

	// 采样率转换到16K
	static std::vector<int16_t> resampleTo16k(const std::vector<int16_t>& input,
		int originalRate,
		Quality quality) {
		if (originalRate == 16000) {
			return input; // 不需要重采样
		}

		double ratio = 16000.0 / originalRate;
		size_t outputSize = static_cast<size_t>(input.size() * ratio + 0.5);
		std::vector<int16_t> output(outputSize);

		switch (quality) {
		case Quality::FAST:
			return resampleFast(input, originalRate, ratio, outputSize);
		case Quality::MEDIUM:
			return resampleMedium(input, originalRate, ratio, outputSize);
		case Quality::HIGH:
			return resampleHigh(input, originalRate, ratio, outputSize);
		default:
			return resampleMedium(input, originalRate, ratio, outputSize);
		}
	}

	// 快速重采样：最近邻插值
	static std::vector<int16_t> resampleFast(const std::vector<int16_t>& input,
		int originalRate,
		double ratio,
		size_t outputSize) {
		std::vector<int16_t> output(outputSize);

		for (size_t i = 0; i < outputSize; ++i) {
			double inputIndex = i / ratio;
			size_t nearestIndex = static_cast<size_t>(inputIndex + 0.5);

			if (nearestIndex >= input.size()) {
				nearestIndex = input.size() - 1;
			}

			output[i] = input[nearestIndex];
		}

		return output;
	}

	// 中等质量重采样：线性插值
	static std::vector<int16_t> resampleMedium(const std::vector<int16_t>& input,
		int originalRate,
		double ratio,
		size_t outputSize) {
		std::vector<int16_t> output(outputSize);

		for (size_t i = 0; i < outputSize; ++i) {
			double inputIndex = i / ratio;
			size_t index1 = static_cast<size_t>(inputIndex);
			double fraction = inputIndex - index1;

			if (index1 >= input.size() - 1) {
				output[i] = input.back();
				continue;
			}

			// 线性插值
			int16_t sample1 = input[index1];
			int16_t sample2 = input[index1 + 1];
			double interpolated = sample1 + (sample2 - sample1) * fraction;

			output[i] = static_cast<int16_t>(std::round(interpolated));
		}

		return output;
	}

	// 高质量重采样：带抗混叠滤波的线性插值
	static std::vector<int16_t> resampleHigh(const std::vector<int16_t>& input,
		int originalRate,
		double ratio,
		size_t outputSize) {
		// 先进行中等质量重采样
		auto output = resampleMedium(input, originalRate, ratio, outputSize);

		// 应用简单的抗混叠滤波
		return applyAntiAliasingFilter(output, originalRate, ratio);
	}

	// 抗混叠滤波
	static std::vector<int16_t> applyAntiAliasingFilter(const std::vector<int16_t>& input,
		int originalRate,
		double ratio) {
		if (ratio >= 1.0) {
			return input; // 上采样不需要抗混叠
		}

		// 简单的移动平均滤波
		std::vector<int16_t> output = input;
		int filterSize = static_cast<int>(3.0 / ratio); // 根据重采样比例调整滤波器大小

		if (filterSize < 3) filterSize = 3;
		if (filterSize > 11) filterSize = 11;

		for (size_t i = filterSize; i < input.size() - filterSize; ++i) {
			int64_t sum = 0;
			for (int j = -filterSize / 2; j <= filterSize / 2; ++j) {
				sum += input[i + j];
			}
			output[i] = static_cast<int16_t>(sum / filterSize);
		}

		return output;
	}
};

class HighQualityPCMConverter {
private:
	// 简单的低通滤波器系数
	static constexpr int FILTER_TAP = 6;
	static constexpr float lpf_coeff[FILTER_TAP] = {
		0.05f, 0.15f, 0.30f, 0.30f, 0.15f, 0.05f
	};

public:
	// 高质量转换：8K双通道 -> 16K单通道
	static std::vector<int16_t> convertHighQuality(const std::vector<int16_t>& input8kStereo) {
		if (input8kStereo.size() % 2 != 0) {
			MSP_LOG_ERROR << "Error: The number of samples in the dual-channel data must be even.";
			return {};
		}

		std::vector<int16_t> output16kMono;
		output16kMono.reserve(input8kStereo.size()); // 16K单通道样本数 = 8K双通道样本数

													 // 一次性处理：同时进行声道混合和采样率转换
		for (size_t i = 0; i < input8kStereo.size() - 2; i += 2) {
			int16_t left1 = input8kStereo[i];
			int16_t right1 = input8kStereo[i + 1];
			int16_t left2 = input8kStereo[i + 2];
			int16_t right2 = input8kStereo[i + 3];

			// 第一个样本点（原始位置）
			int32_t mono1 = (static_cast<int32_t>(left1) + static_cast<int32_t>(right1)) / 2;
			output16kMono.push_back(static_cast<int16_t>(mono1));

			// 第二个样本点（插值位置）- 使用相邻四个点进行插值
			int32_t interpolated = (static_cast<int32_t>(left1) + static_cast<int32_t>(right1) +
				static_cast<int32_t>(left2) + static_cast<int32_t>(right2)) / 4;
			interpolated = std::max(-32768, std::min(32767, interpolated));
			output16kMono.push_back(static_cast<int16_t>(interpolated));
		}

		// 处理最后两个样本点
		if (input8kStereo.size() >= 2) {
			int16_t lastLeft = input8kStereo[input8kStereo.size() - 2];
			int16_t lastRight = input8kStereo[input8kStereo.size() - 1];
			int32_t lastMono = (static_cast<int32_t>(lastLeft) + static_cast<int32_t>(lastRight)) / 2;

			output16kMono.push_back(static_cast<int16_t>(lastMono));
			output16kMono.push_back(static_cast<int16_t>(lastMono));
		}

		// 应用简单的低通滤波
		return applySimpleLowPassFilter(output16kMono);
	}

private:
	// 应用简单的低通滤波器
	static std::vector<int16_t> applySimpleLowPassFilter(const std::vector<int16_t>& input) {
		if (input.size() <= FILTER_TAP) return input;

		std::vector<int16_t> output = input;

		for (size_t i = FILTER_TAP / 2; i < input.size() - FILTER_TAP / 2; ++i) {
			float sum = 0.0f;
			for (int j = 0; j < FILTER_TAP; ++j) {
				int index = static_cast<int>(i) + j - FILTER_TAP / 2;
				sum += input[index] * lpf_coeff[j];
			}
			output[i] = static_cast<int16_t>(std::round(sum));
		}

		return output;
	}
};

const MSP_SERVICE_MEDIA_HANDLER MspSrvMediaHandler[] =
{
    {MEDIA_CMD_BEGIN, nullptr},
    {MEDIA_CMD_CREATE_AUDIO_CH, &MspServiceMedia::CreateAudioChannel},
    {MEDIA_CMD_DELETE_AUDIO_CH, &MspServiceMedia::DeleteAudioChannel},
    {MEDIA_CMD_CREATE_VIDEO_CH, &MspServiceMedia::CreateVideoChannel},
    {MEDIA_CMD_DELETE_VIDEO_CH, &MspServiceMedia::DeleteVideoChannel},
    {MEDIA_CMD_HOLD_AUDIO_CH, &MspServiceMedia::HoldAudioChannel},
    {MEDIA_CMD_MUTE_AUDIO_CH, &MspServiceMedia::MuteAudioChannel},
    {MEDIA_CMD_QUIET_AUDIO_CH, &MspServiceMedia::QuietAudioChannel},
    {DEVICE_CMD_GET_AUDIO_GAIN, &MspServiceMedia::MspGetAudioVolume},
    {DEVICE_CMD_SET_AUDIO_GAIN, &MspServiceMedia::MspSetAudioVolume},
    {DEVICE_CMD_ASSIGN_DEVICE,  &MspServiceMedia::MspAssignSoundCard},
    {DEVICE_CMD_QUERY_DEVICE,   &MspServiceMedia::MspQuerySoundDevice},
    {MEDIA_CMD_DIAL_AGAIN, &MspServiceMedia::MspDialAgain},
    {MEDIA_CMD_MUTE_AUDIO_MIC, &MspServiceMedia::MuteAudioMic},
    {MEDIA_CMD_RELEASE_ALL_CHANNEL, &MspServiceMedia::ReleaseAllChannel},
    {MEDIA_CMD_WINDOW_SHOW_TOP, &MspServiceMedia::ShowWindowOnTop},
    {MEDIA_CMD_SNAPSHOT, &MspServiceMedia::Snapshot},
    {MEDIA_CMD_RECORDSTART, &MspServiceMedia::StartLocalRecord},
    {MEDIA_CMD_RECORDEND, &MspServiceMedia::StopLocalRecord},
    {MEDIA_CMD_GET_VIDEO_BITRATE, &MspServiceMedia::GetVideoBitrate},
    {MEDIA_CMD_SET_VIDEO_FMTTYPE, &MspServiceMedia::SetVideoFmtType},
    {MEDIA_CMD_COPY_VIDEO_CH, &MspServiceMedia::CopyVideoChannel},
    {MEDIA_CMD_SET_RECORD_PATH, &MspServiceMedia::SetLocalRecordParam},
    {MEDIA_CMD_START_WINDOW_SHARE, &MspServiceMedia::StartWindowShare},
    {MEDIA_CMD_STOP_WINDOW_SHARE, &MspServiceMedia::StopWindowShare},
    {MEDIA_CMD_SET_MEDIA_MODE, &MspServiceMedia::SetMediaMode},
	{MEDIA_CMD_START_VIDEO_ROTATE, &MspServiceMedia::StartVideoRotate},
	{MEDIA_CMD_QUERY_VIDEO_INFO, &MspServiceMedia::QueryVideoInfo},
	{MEDIA_CMD_SET_VIDEO_RESIZE_MODE, &MspServiceMedia::SetVideoResizeMode},
	{MEDIA_CMD_WAV_TRANSFER_PCM, &MspServiceMedia::WavTransferPcm},
	{MEDIA_CMD_CALL_MSP_INTERFACE, nullptr},
	{MEDIA_CMD_SWITCH_WINDOW, &MspServiceMedia::SwitchWindow},
    {MEDIA_CMD_END, nullptr},
};

typedef struct _closeMsg {
    int cmd;
    int sessionId;
    int userWindowId;
    int windowHandle;
} CLOSEMSG;
DWORD WINAPI SendCloseMsgThread(LPVOID pParam)
{
    CLOSEMSG *pCloseMsg = (CLOSEMSG *)pParam;
    char cmdBuf[20] = "";
    char userWindowIdBuf[20] = "";
    char windowHandleBuf[20] = "";
    itoa(pCloseMsg->cmd, cmdBuf, 10);
    itoa(pCloseMsg->userWindowId, userWindowIdBuf, 10);
    itoa(pCloseMsg->windowHandle, windowHandleBuf, 10);
    Sleep(50);
    std::string strCloseRep = "{\
			\"rsp\" : " +
        std::string(cmdBuf) + ",\
			\"result\" : " +
        std::string("0") + ",\
			\"windowHandle\" : " +
        std::string(windowHandleBuf) + ",\
			\"userWindowId\" : " +
        std::string(userWindowIdBuf) + ",\
			\"isNeedDestroyWindow\" : " +
        std::string("true") + "\
		}";
    WsManager::getInstance()->send(pCloseMsg->sessionId, strCloseRep);
    delete pCloseMsg;
    return 0;
}

BOOST_LOG_INLINE_GLOBAL_LOGGER_INIT(MediaSDKLog, LogType)
{
    return LogType(keywords::channel = "mediaSDK");
}

void MspExit()
{
    mediasdk_exit();
    SDL_Quit();
}


MspServiceMedia::MspServiceMedia(int cid, MsgDispatcher *pMsgDispatcher) : id(cid), m_pMsgDispatcher(pMsgDispatcher)
{
    MSP_LOG_ENTER;
    quietFlag.store(false);
    m_WssFlowSendThreadsMap.clear();
    // query sound Card
    MSList *lst = NULL;
    if (mediasdk_getAudioDev(&lst, false)) {
        MSList *sp = lst;
        while (sp != NULL) {
            char *outDev = new char[MEDIA_SDK_MAX_DEV_NAME];
            strncpy_s(outDev, MEDIA_SDK_MAX_DEV_NAME, (char *)sp->data, MEDIA_SDK_MAX_DEV_NAME);
            output_list.push_back(outDev);
            sp = sp->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
    if (mediasdk_getAudioDev(&lst, true)) {
        MSList *mic = lst;
        while (mic != NULL) {
            char *inDev = new char[MEDIA_SDK_MAX_DEV_NAME];
            strncpy_s(inDev, MEDIA_SDK_MAX_DEV_NAME, (char *)mic->data, MEDIA_SDK_MAX_DEV_NAME);
            input_list.push_back(inDev);
            mic = mic->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
	m_bid = id;
    asyncSendIsRuning = false;
	clearMediaDataDeque();
    m_UserWindowId2CidMap.clear();
    m_CidAudioBroadcastBufferMap.clear();
    MSP_LOG_EXIT;
}

MspServiceMedia::~MspServiceMedia()
{
    MSP_LOG_ENTER;
    Json::Value param, rsp;
    ReleaseAllChannel(param, rsp);
    MSP_LOG_EXIT;
}

bool MspServiceMedia::ProcessRecvMsg(Json::Value &root, Json::Value &jsonRsp)
{
    MSP_LOG_INFO << "media msg";
    unsigned int ret = 404;
    try {

        // === KMC command routing (via description == "kmc_command", without modifying MspSrvMediaHandler[] cmd table) ===
        if (root.isMember("description") && root["description"].asString() == "kmc_command") {
            m_kmcClient.ProcessKmcMsg(root, jsonRsp);
            return true;
        }
        unsigned int cmd = (0xFFFF & root["cmd"].asUInt());
		MSP_LOG_INFO << "media msg CMD:" << cmd;
        if ((cmd <= MEDIA_CMD_BEGIN) || (cmd >= MEDIA_CMD_END)) {
            return false;
        }
		MSP_LOG_INFO << "MspSrvMediaHandler:" << cmd;
        if (NULL == MspSrvMediaHandler[cmd].classFun) { // some cmds (e.g. MEDIA_CMD_CALL_MSP_INTERFACE) have no handler
            MSP_LOG_WARNING << "ProcessRecvMsg, media cmd has no handler, cmd:" << cmd;
            return false;
        }
        ret = (this->*(MspSrvMediaHandler[cmd].classFun))(root["param"], jsonRsp);
		MSP_LOG_INFO << "MspSrvMediaHandler:" << ret;
        if (ret == MSP_NO_RSP) {
            return false;
        }
        jsonRsp["description"] = root["description"];
        jsonRsp["rsp"] = root["cmd"].asUInt();
        jsonRsp["result"] = Json::Value(ret);
        return true;
    } catch (const std::exception &e) {
        MSP_LOG_ERROR << "process msg failed, what:" << e.what();
        return false;
    } catch (...) {
        MSP_LOG_ERROR << "process msg failed, unknown exception";
        return false;
    }
    return false;
}

// 查询声卡信息并保存到列表中
void MspServiceMedia::CopyCardInfoToList()
{
    output_list.clear();
    input_list.clear();
    // query sound Card
    MSList *lst = NULL;
    if (mediasdk_getAudioDev(&lst, false)) {
        MSList *sp = lst;
        while (sp != NULL) {
            char *outDev = new char[MEDIA_SDK_MAX_DEV_NAME];
            strncpy_s(outDev, MEDIA_SDK_MAX_DEV_NAME, (char *)sp->data, MEDIA_SDK_MAX_DEV_NAME);
            output_list.push_back(outDev);
            sp = sp->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
    if (mediasdk_getAudioDev(&lst, true)) {
        MSList *mic = lst;
        while (mic != NULL) {
            char *inDev = new char[MEDIA_SDK_MAX_DEV_NAME];
            strncpy_s(inDev, MEDIA_SDK_MAX_DEV_NAME, (char *)mic->data, MEDIA_SDK_MAX_DEV_NAME);
            input_list.push_back(inDev);
            mic = mic->next;
        }
        mediasdk_freeList(lst);
        lst = NULL;
    }
}

void MspServiceMedia::StartMediaErrorFlushLoop()
{
    // V1121.09(P1-5): 媒体错误回调统一由单独线程串行发送，避免多路同时回调并发写 websocket
    std::thread([]() {
        while (true) {
            std::vector<std::pair<int, int> > batch;
            {
                boost::mutex::scoped_lock guard(s_mediaErrMutex);
                batch.swap(s_mediaErrQueue);
            }
            for (size_t i = 0; i < batch.size(); ++i) {
                Json::Value jsonRsp;
                jsonRsp["description"] = "msp_media_error";
                jsonRsp["rsp"] = MEDIA_NOTIFY_CMD_ERROR;
                jsonRsp["resID"] = batch[i].first;
                WsManager::getInstance()->send(batch[i].second, jsonRsp.toStyledString());
            }
            Sleep(100);
        }
    }).detach();
}

void MspServiceMedia::MediaErrorCallback(int cid, int bid)
{
    MSP_LOG_ERROR << "MspServiceMedia::MediaErrorCallback cid: " << cid;
    // V1121.09(P1-5): 仅入队，不阻塞、不在解码线程做 websocket 发送
    boost::mutex::scoped_lock guard(s_mediaErrMutex);
    s_mediaErrQueue.push_back(std::make_pair(cid, bid));
    if (!s_mediaErrThreadStarted) {
        s_mediaErrThreadStarted = true;
        StartMediaErrorFlushLoop();
    }
}

int MspServiceMedia::CreateAudioChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    INT64 resID = param["resID"].asInt64();
    string number = "";
    if (param["mediaInfo"]["number"].type() != Json::nullValue) {
        number = param["mediaInfo"]["number"].asCString();
    }

    if (param["mediaInfo"]["audioFile"].type() != Json::nullValue ||
        param["mediaInfo"]["audioBase64"].type() != Json::nullValue) {
        Sleep(500);
        return CreateAudioBroadcastChannel(param, rsp);
    }

    const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
    const char *localIP = param["mediaInfo"]["localIP"].asCString();
    INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
    INT32 localPort = param["mediaInfo"]["localPort"].asInt();
    INT32 playload = param["mediaInfo"]["playload"].asInt();
    UINT32 ssrc = 0;
    int ret = 0;
    if (param["mediaInfo"]["ssrc"].type() != Json::nullValue) {
        ssrc = param["mediaInfo"]["ssrc"].asUInt();
    }
    // 仅针对带加密参数的语音通道：ssrc 为 0 时生成随机值，保证加密媒体流通道正常建立 //hwd
    bool isEncrypt = param["mediaInfo"].isMember("isEncrypt") && param["mediaInfo"]["isEncrypt"].asBool();
    if (isEncrypt && ssrc == 0) {
        ssrc = GenerateRandomSSRC();
        MSP_LOG_INFO << "[CreateAudioChannel] encrypted channel ssrc is 0, generate random ssrc=" << ssrc;
    }
    rsp["resID"] = param["resID"];

    long long user = 0;
    long long peerUser = 0;


    if (param["mediaInfo"].isMember("user")) {
        user = stringToLL(param["mediaInfo"]["user"].asString());
    }

    if (param["mediaInfo"].isMember("peerUser")) {
        peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
    }

    MSP_LOG_INFO << "CreateAudioChannel: user: " << user << " peerUser: " << peerUser;
    MSP_LOG_INFO << "CreateAudioChannel: " << resID;

    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it != voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " already exist";
        return MSP_ERR_RESOURCE_EXIST;
    }
    MspAudioChannel ch(new VoiceChannelMS2(resID));
    if (ch == NULL) {
        MSP_LOG_ERROR << "create voice channel failed!";
        return MSP_ERR_NO_RESOURCE;
    }
    ch->setMediaDataCallbakFun(MspServiceMedia::noticyAudioMediaDatatoUppe);
    ch->SetUser(user, peerUser);
    ch->setGroupNumber(number);

    CopyCardInfoToList();
    // 此处判断通过号码查询到的声卡信息和本地声卡信息是否一致,不是返回事件说明,但不影响媒体通道的建立
    std::string speaker = "";
    std::string mic = "";
    bool isNumberNeed = true;

    if (!number.empty()) {
        if (soundDeviceMap.size() != 0) {
            if (soundDeviceMap.find(number) != soundDeviceMap.end()) {
                auto info = soundDeviceMap[number];
                if (!info.outputDevInfo.empty()) {
                    auto tempSpeaker = info.outputDevInfo;
                    bool isOuputExist = false;
                    OUTPUT_LIST::iterator outIt;
                    for (outIt = output_list.begin(); outIt != output_list.end(); ++outIt) {
                        if (strncmp(*outIt, tempSpeaker.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
                            isOuputExist = true;
                            break;
                        }
                    }
                    if (isOuputExist) {
                        speaker = tempSpeaker;
                    } else {
                        isNumberNeed = false;
                        rsp["errDesc"].append("Output Sound Card Info is Change");
                    }
                }

                if (!info.inputDevInfo.empty()) {
                    auto tempMic = info.inputDevInfo;

                    bool isInputExist = false;
                    OUTPUT_LIST::iterator inIt;
                    for (inIt = input_list.begin(); inIt != input_list.end(); ++inIt) {
                        if (strncmp(*inIt, tempMic.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
                            isInputExist = true;
                            break;
                        }
                    }
                    if (isInputExist) {
                        mic = tempMic;
                    } else {
                        isNumberNeed = false;
                        rsp["errDesc"].append("Input Sound Card Info is Change");
                    }
                }
                if (!isNumberNeed) {
                    soundDeviceMap.erase(number);
                }
            }
        }
    }

    MSP_LOG_INFO << "soundCardMap.size = " << soundDeviceMap.size();
    if (speaker.empty()) {
        MSP_LOG_INFO << "speaker is NULL";
    } else {
        MSP_LOG_INFO << "speaker is " << speaker;
    }

    if (mic.empty()) {
        MSP_LOG_INFO << "mic is NULL";
    } else {
        MSP_LOG_INFO << "mic is " << mic;
    }

    // === Parse KMC encryption params (new) ===
    int encType = ENCRYPTION_GETKEY_FROMCENTER;
    uint64_t kmcSessionId = 0;
    if (param["mediaInfo"].isMember("isEncrypt") && param["mediaInfo"]["isEncrypt"].asBool()) {
        if (param["mediaInfo"].isMember("encType")) {
            encType = param["mediaInfo"]["encType"].asInt();
        }
        if (encType == ENCRYPTION_GETKEY_FROMKMC) {
            kmcSessionId = param["mediaInfo"].get("kmcSessionId", 0).asUInt64();
            MSP_LOG_INFO << "CreateAudioChannel: KMC encryption, sessionId=" << kmcSessionId;
        }
    }

    ret = ch->BuildAudio(localPort, remoteIP, remotePort, playload, NULL, 80, true, 0, NULL, 1, localIP,
        speaker.empty() ? NULL : speaker.c_str(), mic.empty() ? NULL : mic.c_str(),
        (encType != ENCRYPTION_GETKEY_FROMCENTER), encType, 0, kmcSessionId);
    MSP_LOG_INFO << "BuildAudio: ret= " << ret;
    if (ret != 0) {
        MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
        return ret;
    }

    bool bsending = true;
    if (!param["mediaInfo"]["recvOnly"].empty()) {
        bsending = !param["mediaInfo"]["recvOnly"].asBool();
    }
    ch->UserConfigAudio(bsending, !quietFlag.load());

    ch->sendAudio_probePacket(ssrc, 5, 5000);

    // 如果设置了全局变量，新的音频通道要统一设置成改音量
    if (globalVolume != 0) {
        if (globalVolume < 0) {
            globalVolume = 0;
        }
        if (globalVolume > 100) {
            globalVolume = 100;
        }
        float totalVolume = ((float)globalVolume) / 5.0 - 10.0;
        if (0 > totalVolume && -8 <= totalVolume) {
            totalVolume *= 1.5;
        } else if (-8 > totalVolume) {
            totalVolume = (totalVolume + 8.0) * 7.0 + totalVolume * 1.5;
        }
        MSP_LOG_INFO << "set Audio Volume: resID: " << resID << " globalVolume:" << globalVolume <<
            " volume_set_db_gain:" << totalVolume;

        ch->SetPlaybackGainDB(totalVolume);
    }
    AudioChannelStruct *audioStruct = new AudioChannelStruct();
    audioStruct->callNumber = number;
    audioStruct->audioChannel = ch;
    voiceChannelMap[resID] = audioStruct;
    auto vit = videoChannelMap.find(resID);
    if (vit == videoChannelMap.end()) {
        ch->registerErrorCallback(MediaErrorCallback, id);
    }

    return ret;
}

void noticyMediaStream2toUppe(int cid, int id)
{
	MSP_LOG_INFO << "Enter noticyMediaStream2toUppe...";
	std::string strCloseRep =
		"{\
		\"rsp\" : 65555,\
		\"cid\" : " + std::to_string(cid) + "\
		}";
	WsManager::getInstance()->send(id, strCloseRep);
}

int MspServiceMedia::CreateAudioBroadcastChannel(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "CreateAudioBroadcastChannel enter.";
    StruAudioInputData struAudioInputData = { 0 };

    INT64 resID = param["resID"].asInt64();
    string number = "";
    if (param["mediaInfo"]["number"].type() != Json::nullValue) {
        number = param["mediaInfo"]["number"].asCString();
    }

    const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
    const char *localIP = param["mediaInfo"]["localIP"].asCString();
    INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
    INT32 localPort = param["mediaInfo"]["localPort"].asInt();
    INT32 playload = param["mediaInfo"]["playload"].asInt();
    UINT32 ssrc = 0;
    int ret = 0;

    if (param["mediaInfo"]["audioFile"].type() != Json::nullValue) {
        struAudioInputData.audioFile = param["mediaInfo"]["audioFile"].asCString();
        MSP_LOG_INFO << "[CreateAudioBroadcastChannel] audioFile:" << struAudioInputData.audioFile;
    } else if (param["mediaInfo"]["audioBase64"].type() != Json::nullValue) {
        std::string base64AudioMsg = param["mediaInfo"]["audioBase64"].asString();
        MSP_LOG_DEBUG << "[CreateAudioBroadcastChannel] base64AudioMsg: " << base64AudioMsg;
        std::map<INT64, unsigned char *>::iterator itMap = m_CidAudioBroadcastBufferMap.find(resID);
        unsigned char *pCharBuffer = nullptr;
        pCharBuffer = (unsigned char *)malloc(MAX_AUDIO_BROADCAST_BUFFER_SIZE);
        memset(pCharBuffer, 0, MAX_AUDIO_BROADCAST_BUFFER_SIZE);
        if (itMap == m_CidAudioBroadcastBufferMap.end()) {
            m_CidAudioBroadcastBufferMap.insert(std::map<INT64, unsigned char *>::value_type(resID, pCharBuffer));
        } else {
            MSP_LOG_INFO << "AudioBroadcastBuffer exist in Map, cid=" << itMap->first;
            free(itMap->second);
            itMap->second = pCharBuffer;
        }
        struAudioInputData.audioBufferData = pCharBuffer;
        struAudioInputData.audioBufferLength =
            Base64DecodeEx(base64AudioMsg, pCharBuffer, MAX_AUDIO_BROADCAST_BUFFER_SIZE);
        MSP_LOG_INFO << "[CreateAudioBroadcastChannel] strAudioMsg bin lenght=" << struAudioInputData.audioBufferLength;
    }

    if (param["mediaInfo"]["ssrc"].type() != Json::nullValue) {
        ssrc = param["mediaInfo"]["ssrc"].asUInt();
    }
    rsp["resID"] = param["resID"];
    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it != voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " already exist.";
        return MSP_ERR_RESOURCE_EXIST;
    }
    MspAudioChannel ch(new VoiceChannelMS2(resID));
    if (ch == NULL) {
        MSP_LOG_ERROR << "create voice channel failed!";
        return MSP_ERR_NO_RESOURCE;
    }

    struAudioInputData.local_ip = localIP;
    struAudioInputData.local_port = localPort;
    struAudioInputData.remote_ip = remoteIP;
    struAudioInputData.remote_port = remotePort;
    struAudioInputData.payload = playload;
    struAudioInputData.fmtp = NULL;
    struAudioInputData.srtpKey = NULL;
    ch->SetNotifyFunc2Upper(noticyMediaStream2toUppe);
	ch->SetCidAndWsId(param["resID"].asInt(),id);
    ret = ch->BuildAudoBroadcast(struAudioInputData);

    MSP_LOG_INFO << "BuildAudio, ret= " << ret;
    if (ret != 0) {
        MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
        return ret;
    }

    bool bsending = true;
    if (!param["mediaInfo"]["recvOnly"].empty()) {
        bsending = !param["mediaInfo"]["recvOnly"].asBool();
    }
    ch->sendAudio_probePacket(ssrc, 5, 5000);

    AudioChannelStruct *audioStruct = new AudioChannelStruct();
    audioStruct->callNumber = number;
    audioStruct->audioChannel = ch;
    voiceChannelMap[resID] = audioStruct;
    auto vit = videoChannelMap.find(resID);
    if (vit == videoChannelMap.end()) {
        ch->registerErrorCallback(MediaErrorCallback, id);
    }

    return ret;
}

int MspServiceMedia::AddVoiceChannel(MspAudioChannel ch, const char *local_ip, int local_port, const char *remote_ip,
    int remote_port, int payload, unsigned int ssrc, const char *fmtp, int jitter, bool ec, int bitrate)
{
    int ret = ch->BuildAudio(local_port, remote_ip, remote_port, payload, NULL, 0, ec, 0, NULL, 1, local_ip);
    MSP_LOG_INFO << "BuildAudio: ret= " << ret;
    if (ret != 0) {
        MSP_LOG_ERROR << "BuildAudio failed, ret =" << ret;
        return ret;
    }
    ch->sendAudio_probePacket(ssrc, 5, 5000);

    ch->SetPlayout(true);
    ch->SetSend(true);

    return MSP_SUCCESS;
}


int MspServiceMedia::DeleteAudioChannel(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_ENTER;
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    AudioChannelStruct *audioStruct = NULL;
    MspAudioChannel ch = NULL;
    {
        // V1121.09(P0-2): 这里只从 map 摘除，Teardown/delete 放到锁外，避免单通道释放阻塞其他通道
        boost::mutex::scoped_lock guard(mutexRes);
        auto it = voiceChannelMap.find(resID);
        if (it == voiceChannelMap.end()) {
            MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
            return MSP_ERR_RESOURCE_NOT_EXIST;
        }
        audioStruct = it->second;
        ch = audioStruct->audioChannel;
        voiceChannelMap.erase(it);
    }

    if (ch == NULL) {
        delete audioStruct;
        MSP_LOG_EXIT;
        return MSP_SUCCESS;
    }

    // V1121.09(P0-3): Teardown 放到工作线程并限时等待，避免持有锁阻塞消息处理线程
    const int TEARDOWN_TIMEOUT_MS = 3000;
    std::shared_ptr<std::atomic<bool> > done = std::make_shared<std::atomic<bool> >(false);
    std::thread([ch, done]() {
        if (ch->IsBroadcast()) {
            ch->CancelAudoBroadcast();
        } else {
            ch->TeardownAudio();
        }
        done->store(true);
    }).detach();

    int waited = 0;
    while (waited < TEARDOWN_TIMEOUT_MS && !done->load()) {
        Sleep(50);
        waited += 50;
    }

    if (!done->load()) {
        // 超时不再兜底释放，保留后台线程访问；记录告警，可用dump定位
        MSP_LOG_ERROR << "DeleteAudioChannel teardown timeout(" << TEARDOWN_TIMEOUT_MS
            << "ms), keep channel alive to avoid use-after-free, resID: " << resID;
        boost::mutex::scoped_lock guard(mutexRes);
        m_zombieAudioChannels.push_back(audioStruct);
    } else {
        delete ch;
        delete audioStruct;
    }

    {
        boost::mutex::scoped_lock guard(mutexRes);
        std::map<INT64, unsigned char *>::iterator itMap = m_CidAudioBroadcastBufferMap.find(resID);
        if (itMap != m_CidAudioBroadcastBufferMap.end()) {
            free(itMap->second);
            m_CidAudioBroadcastBufferMap.erase(itMap);
        }
    }
    MSP_LOG_EXIT;
    return MSP_SUCCESS;
}

int MspServiceMedia::HoldAudioChannel(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }

    bool hold = param["hold"].asBool();
    auto audioStruct = it->second;
    MspAudioChannel ch = audioStruct->audioChannel;
    if (hold) {
        ch->audioCallHold();
    } else {
        ch->audioCallUnhold();
    }

    return MSP_SUCCESS;
}

int MspServiceMedia::MuteAudioChannel(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = -1;
    if (param["resID"].type() != Json::nullValue) {
        resID = param["resID"].asInt64();
        rsp["resID"] = param["resID"];
    }
    bool mute = param["mute"].asBool();
    rsp["mute"] = mute;
    MSP_LOG_INFO << "MuteAudioChannel: resID:" << resID << ",mute" << mute;
    if (resID != -1) {
        auto it = voiceChannelMap.find(resID);
        if (it == voiceChannelMap.end()) {
            MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
            return MSP_ERR_RESOURCE_NOT_EXIST;
        }

        auto audioStruct = it->second;
        MspAudioChannel ch = audioStruct->audioChannel;
        // MspAudioChannel ch = it->second;
        ch->SetSend(!mute);
        return MSP_SUCCESS;
    }
    MSP_RES_AC::iterator voiceIt;
    for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); voiceIt++) {
        auto audioStruct = voiceIt->second;
        MspAudioChannel ch = audioStruct->audioChannel;
        ch->SetSend(!mute);
    }
    return MSP_SUCCESS;
}

// 应余林浩要求,在这里加一个静音麦克风的操作
int MspServiceMedia::MuteAudioMic(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = -1;
    if (param["resID"].type() != Json::nullValue) {
        resID = param["resID"].asInt64();
        rsp["resID"] = param["resID"];
    }
    bool mute = param["mute"].asBool();
    rsp["mute"] = mute;
    MSP_LOG_INFO << "MuteAudioMic: resID:" << resID << ",mute" << mute;
    if (resID != -1) {
        auto it = voiceChannelMap.find(resID);
        if (it == voiceChannelMap.end()) {
            MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
            return MSP_ERR_RESOURCE_NOT_EXIST;
        }

        auto audioStruct = it->second;
        MspAudioChannel ch = audioStruct->audioChannel;
        ch->SetSend(!mute);
        return MSP_SUCCESS;
    }
    MSP_RES_AC::iterator voiceIt;
    for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); voiceIt++) {
        auto audioStruct = voiceIt->second;
        MspAudioChannel ch = audioStruct->audioChannel;
        ch->SetSend(!mute);
    }
    return MSP_SUCCESS;
}


int MspServiceMedia::QuietAudioChannel(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = param["resID"].asInt64();
    auto value = param["quiet"];
    if (value == Json::nullValue) {
        return MSP_NO_RSP;
    }
    bool quiet = param["quiet"].asBool();


    rsp["resID"] = param["resID"];
    rsp["quiet"] = quiet;
    rsp["peerID"] = param["peerID"];

    MSP_RES_AC::iterator it;
    if (resID == -1) {
        quietFlag.store(quiet);
        for (it = voiceChannelMap.begin(); it != voiceChannelMap.end(); it++) {
            auto audioStruct = it->second;
            MspAudioChannel ch = audioStruct->audioChannel;
            ch->SetPlayout(!quiet);
        }
        return MSP_SUCCESS;
    } else {
        it = voiceChannelMap.find(resID);
        if (it == voiceChannelMap.end()) {
            MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
            return MSP_ERR_RESOURCE_NOT_EXIST;
        }
        auto audioStruct = it->second;
        MspAudioChannel ch = audioStruct->audioChannel;
        ch->SetPlayout(!quiet);
    }

    return MSP_SUCCESS;
}

long long MspServiceMedia::stringToLL(std::string str)
{
    std::stringstream strStream;
    strStream << str;
    long long ll;
    strStream >> ll;
    return ll;
}

void MspServiceMedia::SpsPpsDataCallback(SpsPpsCallbackData* spspps_info)
{
	MSP_LOG_INFO << "Enter SpsPpsDataCallback...";
    Json::Value jsonRsp;
    jsonRsp["description"] = "OnVideoStreamEvent";
    jsonRsp["rsp"] = 65556;
    jsonRsp["height"] = spspps_info->height;
    jsonRsp["width"] = spspps_info->width;
    jsonRsp["video"] = spspps_info->video;
	WsManager::getInstance()->send(MspServiceMedia::m_bid, jsonRsp.toStyledString());
}
// 判断当前进程使用内存,单位(KB)
int MspServiceMedia::GetProcessMemoryUsage()
{
    HANDLE hProc = GetCurrentProcess();
    PROCESS_MEMORY_COUNTERS_EX pmc;
    BOOL ret = GetProcessMemoryInfo(hProc, (PROCESS_MEMORY_COUNTERS *)&pmc, sizeof(PROCESS_MEMORY_COUNTERS_EX));
    if (!ret)
    {
        MSP_LOG_WARNING << "GetProcessMemoryInfo error:" << GetLastError();
        return -1;
    }

    size_t private_kb = pmc.PrivateUsage / 1024;      // 私有内存 KB
    size_t working_kb = pmc.WorkingSetSize / 1024;    // 工作集物理内存 KB

    MSP_LOG_INFO << "Current private memory: " << private_kb << " KB | Working set: " << working_kb << " KB";
    return private_kb;
}

// 视频业务场景, 启用滤镜开关后需要检查进程内存与系统CPU, 任一超限则关闭滤镜并推送FilterLimit_Warning事件
int MspServiceMedia::CheckFilterResourceLimit(int mem, int mem_threshold_kb, double cpu, int cpu_threshold)
{
    bool cpuExceed = (cpu >= cpu_threshold);
    bool memExceed = (mem >= mem_threshold_kb);
    if (!cpuExceed && !memExceed) {
        return 1;
    }

    Json::Value jsonRsp;
    jsonRsp["rsp"] = 20483;
    jsonRsp["result"] = 0;
    jsonRsp["description"] = "FilterLimit_Warning";
    jsonRsp["mem"] = mem;
    jsonRsp["mem_threshold_kb"] = mem_threshold_kb;
    jsonRsp["cpu"] = cpu;
    jsonRsp["cpu_threshold"] = cpu_threshold;
    jsonRsp["openfilter"] = 0;

    WsManager::getInstance()->send(id, jsonRsp.toStyledString());
    MSP_LOG_WARNING << "Filter limit reached, disable filter. mem: " << mem << " KB (threshold " << mem_threshold_kb
                    << " KB), cpu: " << cpu << "% (threshold " << cpu_threshold << "%), rsp: 20483";
    return 0;
}

/**
 * CPU 使用率采样线程。
 *
 * 使用 PDH 计数器 \Processor Information(_Total)\% Processor Utility 采集
 * 系统整体 CPU 使用率，与 Windows 任务管理器口径一致（非传统的“忙碌时间占比”，
 * 会随 CPU 频率动态折算，睿频时可能超过 100%）。
 *
 * 逻辑：
 *   1. 打开 PDH 查询并绑定 _Total 计数器；
 *   2. 先采集一次建立基线；
 *   3. 循环：sleep(interval_ms) -> 采集一次 -> 格式化取值 -> 写入 g_lastSysCpu；
 *   4. 采集失败仅记录日志并继续，不退出循环。
 *
 * 注意：interval_ms 最小 100ms；需链接 pdh.lib。
 */

void MspServiceMedia::CpuPatrolProcess()
{
    int interval_ms = lp_config_get_int(get_cfg(), "control", "cpu_patrol_interval_ms", 1000);
    if (interval_ms < 100) interval_ms = 100;

    // 打开 PDH 查询并添加计数器
    PDH_HQUERY hQuery = nullptr;
    PDH_HCOUNTER hCounter = nullptr;
    PDH_STATUS status = PdhOpenQuery(NULL, 0, &hQuery);
    if (status != ERROR_SUCCESS) {
        MSP_LOG_WARNING << "PdhOpenQuery error: " << status;
        return;
    }

    // Win8+ 任务管理器对应的是 % Processor Utility
    status = PdhAddCounter(hQuery, TEXT("\\Processor Information(_Total)\\% Processor Utility"), 0, &hCounter);
    if (status != ERROR_SUCCESS) {
        MSP_LOG_WARNING << "PdhAddCounter error: " << status;
        PdhCloseQuery(hQuery);
        return;
    }

    // 第一次采集只是初始化，不返回有效值
    PdhCollectQueryData(hQuery);
    MSP_LOG_INFO << "CpuPatrol start, interval_ms: " << interval_ms;
    while (true) {
        std::this_thread::sleep_for(std::chrono::milliseconds(interval_ms));

        status = PdhCollectQueryData(hQuery);
        if (status != ERROR_SUCCESS) {
            MSP_LOG_WARNING << "PdhCollectQueryData error: " << status;
            continue;
        }

        PDH_FMT_COUNTERVALUE value;
        status = PdhGetFormattedCounterValue(hCounter, PDH_FMT_DOUBLE, NULL, &value);
        if (status == ERROR_SUCCESS) {
            g_lastSysCpu.store(value.doubleValue);
            MSP_LOG_DEBUG << "CpuPatrol sample, system cpu: " << value.doubleValue << "%";
        }
    }

    PdhCloseQuery(hQuery);  // 实际不会走到这里，循环是无限的
}
//创建一个视频通道
int MspServiceMedia::CreateVideoChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
	INT64 resID = 0; 
	const char *remoteIP = param["mediaInfo"]["remoteIP"].asCString();
	const char *localIP = param["mediaInfo"]["localIP"].asCString();
	INT32 remotePort = param["mediaInfo"]["remotePort"].asInt();
	INT32 localPort = param["mediaInfo"]["localPort"].asInt();
	INT32 playload = param["mediaInfo"]["playload"].asInt();
	INT32 iWidth = param["mediaInfo"]["width"].asInt();
	INT32 iHeight = param["mediaInfo"]["height"].asInt();
	int videoResizeMode = 0;
    bool bIsHDVideoMode = false;
	bool bVideoConfLocalWindow = true; 
	UINT32 ssrc = 0;
	int ret = 0;
    long long user = 0;
    long long peerUser = 0;
    INT32 iUserWindowId = 0;

    if (param["mediaInfo"].isMember("user")) {
        user = stringToLL(param["mediaInfo"]["user"].asString());
    }
    MSP_LOG_INFO << "CreateVideoChannel: peerUser";
    if (param["mediaInfo"].isMember("peerUser")) {
        peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
    }
    if (param["mediaInfo"].isMember("videoConfLocalWindow")) {
        bVideoConfLocalWindow = param["mediaInfo"]["videoConfLocalWindow"].asBool();
    }
    if (!param["mediaInfo"]["userWindowId"].empty()) {
        iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
    }
    if (!param["resID"].empty()) {
        resID = param["resID"].asInt();
    }
    if (param["mediaInfo"].isMember("videoResizeMode")) {
        videoResizeMode = param["mediaInfo"]["videoResizeMode"].asInt();
    }
    if (param["mediaInfo"].isMember("HDVideoMode")) {
        bIsHDVideoMode = param["mediaInfo"]["HDVideoMode"].asBool();
    }
	MSP_LOG_INFO << "------------- CreateVideoChannel videoResizeMode:" <<  videoResizeMode << ", HDVideoMode:" << bIsHDVideoMode;
    MSP_LOG_INFO << "[CreateVideoChannel] dst_resID:" << resID << ", userWindowId:" << iUserWindowId <<
        ", videoConfLocalWindow:" << bVideoConfLocalWindow;
    MSP_LOG_INFO << "[CreateVideoChannel] enter, videoChannelMap.size:" << videoChannelMap.size();

    bool isPluginsMod = false;
    bool isWssflowMod = false;
    int iMode = WINDOW_MODE_TYPE;
    if (param["mediaInfo"].isMember("mode")) {
        std::string modeValue = param["mediaInfo"]["mode"].asString();
        if (modeValue == std::string("plugins")) {
            isPluginsMod = true;
            iMode = PLUGINS_MODE_TYPE;
        } else if (modeValue == std::string("wssflow")) {
            isWssflowMod = true;
            iMode = WSSFLOW_MODE_TYPE;
        } else if (modeValue == std::string("window")) {
            iMode = WINDOW_MODE_TYPE;
        }
    }
    MSP_LOG_INFO << "------------- CreateVideoChannel videoResizeMode:1";
    if (!param["mediaInfo"]["ssrc"].empty()) {
        ssrc = param["mediaInfo"]["ssrc"].asUInt();
    }
    rsp["resID"] = param["resID"];

    bool recvOnly = false;
    if (!param["mediaInfo"]["recvOnly"].empty()) {
        recvOnly = param["mediaInfo"]["recvOnly"].asBool();
    }
    MSP_LOG_INFO << "CreateVideoChannel: recvOnly=" << recvOnly;


    auto it = videoChannelMap.find(resID);

    if (it != videoChannelMap.end()) {
        MSP_LOG_WARNING << "video channel: " << resID << " already exist";
        return MSP_ERR_RESOURCE_EXIST;
    }

    MspVideoChannel ch = VideoChannelMS2::new_VideoChannel(resID, resID);
    MspMediaManager *mediaManager = &MspMediaManager::getInstance();
    ch->SetMediaManager64(mediaManager);
    ch->registerErrorCallback(MediaErrorCallback, id);//直接只用了session id
    ch->setMediaDataCallbakFun(MspServiceMedia::noticyMediaDatatoUppe);
    INT64 windHandle = NULL;
    windHandle = param["winHandle"].asInt64();
    VideoRenderPlayer *pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
    MSP_LOG_INFO << "[CreateVideoChannel] getVideoRenderPlayer, cid:" << resID
                 << ", player:" << (pVideoRenderPlayer ? "exists" : "null");
    std::string fmt = "CIF"; // 支持CIF QCIF D1 720P 1080P
	int oriwidth = 640;
	int oriheight = 480;
    if (!param["mediaInfo"]["fmt"].empty()) {
        fmt = param["mediaInfo"]["fmt"].asCString();
		ch->SetVideoFmt(fmt);
		if (fmt == "0") {
			fmt = "CIF";
			oriwidth = 352;
			oriheight = 288;
		}else if (fmt == "1") {
			fmt = "QCIF";
			oriwidth = 176;
			oriheight = 144;
		}
		else if (fmt == "2") {
			fmt = "D1";
			oriwidth = 640;
			oriheight = 480;
		}
		else if (fmt == "3") {
			fmt = "720P";
			oriwidth = 1280;
			oriheight = 720;
		}
		else if (fmt == "4") {
			fmt = "1080P";
			oriwidth = 1920;
			oriheight = 1080;
		}
		else if (fmt == "5") {
			fmt = "2K";
			oriwidth = 2560;
			oriheight = 1440;
		}
		else if (fmt == "6") {
			fmt = "4K";
			oriwidth = 3840;
			oriheight = 2160;
		}
	}
 
    reload_cfg();
    int openfilter = lp_config_get_int(get_cfg(), "control", "openfilter", 0);
    if(openfilter) {
        int mem_threshold_kb = lp_config_get_int(get_cfg(), "control", "mem_threshold_kb", 1887437); // 进程已占用内存(单位KB, 默认值:1.8G)
        int cpu_threshold = lp_config_get_int(get_cfg(), "control", "cpu_threshold", 95); // CPU使用率(默认值:95%)
        int mem = GetProcessMemoryUsage();
        double cpu = g_lastSysCpu.load();
        MSP_LOG_INFO << "Threshold check, process used memory: " << mem << " KB (threshold " << mem_threshold_kb
                     << " KB), system cpu: " << cpu << "% (threshold " << cpu_threshold << "%)";
        //任一超限则关闭滤镜并推送一次FilterLimit_Warning事件(20483)
        openfilter = CheckFilterResourceLimit(mem, mem_threshold_kb, cpu, cpu_threshold);
    }
    ch->SetVideoOpenFilter(openfilter);
    MSP_LOG_INFO << "Set video channel openfilter : " << openfilter;
    
    bool bCreateRenderPlayer = false;

    // 创建channel失败或异常时统一回滚：结束媒体通道、删除渲染player，保证wssflow监听的端口被释放
    auto rollbackCreateChannel = [&](bool bDeleteRenderPlayer) {
        MSP_LOG_ERROR << "[CreateVideoChannel] rollback channel, cid:" << resID << ", deleteRenderPlayer:" << bDeleteRenderPlayer;
        if (NULL != ch) {
            ch->TeardownVideo();
            delete ch;
            ch = NULL;
        }
        videoChannelMap.erase(resID);
        if (true == bDeleteRenderPlayer) {
            VideoRenderPlayer *pLeftPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
            if (NULL != pLeftPlayer) {
                pLeftPlayer->endPlay();
                VideoRenderPlayerManager_T.deleteVideoRenderPlayer(resID);
            }
        }
        std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.begin();
        while (itMap != m_UserWindowId2CidMap.end()) {
            if (itMap->second == (int)resID) {
                m_UserWindowId2CidMap.erase(itMap);
                break;
            }
            itMap++;
        }
        WsManager::getInstance()->ReleaseYuvSession(resID);
        AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
    };

    try {
        if (NULL == pVideoRenderPlayer) {
            pVideoRenderPlayer = VideoRenderPlayerManager::CreateVideoRenderPlayer(iMode, resID, user, peerUser);
            if (NULL == pVideoRenderPlayer) {
                MSP_LOG_ERROR << "[CreateVideoChannel] create VideoRenderPlayer failed, cid:" << resID;
                rollbackCreateChannel(false);
                return MSP_ERR_NO_RESOURCE;
            }
            bCreateRenderPlayer = true;
            pVideoRenderPlayer->setOpenfilter(openfilter);
            pVideoRenderPlayer->setVideoResizeMode(videoResizeMode);
            pVideoRenderPlayer->setIsHDVideoMode(bIsHDVideoMode);
            pVideoRenderPlayer->setVideoOriSize(oriwidth, oriheight);
            VideoRenderPlayerManager_T.addVideoRenderPlayer(resID, pVideoRenderPlayer);
            MSP_LOG_INFO << "Create new VideoRenderPlayer, cid:" << resID;
        } else {
            MSP_LOG_INFO << "get exist VideoRenderPlayer, cid:" << resID;
        }

        ch->SetUser(user, peerUser);
        // === Parse KMC encryption params (new) ===
        int encType = ENCRYPTION_GETKEY_FROMCENTER;
        uint64_t kmcSessionId = 0;
        if (param["mediaInfo"].isMember("isEncrypt") && param["mediaInfo"]["isEncrypt"].asBool()) {
            if (param["mediaInfo"].isMember("encType")) {
                encType = param["mediaInfo"]["encType"].asInt();
            }
            if (encType == ENCRYPTION_GETKEY_FROMKMC) {
                kmcSessionId = param["mediaInfo"].get("kmcSessionId", 0).asUInt64();
                MSP_LOG_INFO << "CreateVideoChannel: KMC encryption, sessionId=" << kmcSessionId;
            }
        }
        ch->SetUser(user, peerUser);
        ret = ch->BuildVideo(localPort, remoteIP, remotePort, playload, fmt.c_str(), 200, NULL, VideoStreamSendRecv, NULL, 1, recvOnly ? 0:1, localIP,
            0, 0, 0, encType, kmcSessionId);
        if (ret != MSP_SUCCESS)
        {
            MSP_LOG_ERROR << "[CreateVideoChannel] BuildVideo failed, ret:" << ret << ", cid:" << resID;
            rollbackCreateChannel(bCreateRenderPlayer);
            return ret;
        }
        ch->SetVideoResizeMode(videoResizeMode);
        ch->sendVideo_probePacket(ssrc, 500, 10);
        // 为放映机安装播放器
        MspVideoProjector *videoRender = dynamic_cast<MspVideoProjector *>(ch->GetVideoRender64());
        if (videoRender != NULL) {
            videoRender->SetResourceID(user, peerUser);
            // 配置播放器
            if (WSSFLOW_MODE_TYPE == iMode) {
                std::string fmtType = param["mediaInfo"]["fmtType"].asString();
                MSP_LOG_INFO << "setFmtType=" << fmtType;
                pVideoRenderPlayer->setShowVideoConfLocalWindowFlag(bVideoConfLocalWindow);
                ((PushflowRenderPlayer *)pVideoRenderPlayer)->setFmtType(fmtType, iWidth, iHeight);
            } else if (WINDOW_MODE_TYPE == iMode) {
                ((QtWindowRenderPlayer *)pVideoRenderPlayer)->CreatePlayDrive((HWND)windHandle, bVideoConfLocalWindow);
                ((QtWindowRenderPlayer*)pVideoRenderPlayer)->SetWindowSize(iWidth, iHeight);
            }
            pVideoRenderPlayer->startPlay();
            if (false == videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer)) {
                MSP_LOG_ERROR << "[CreateVideoChannel] InstallVideoRenderPlayer failed, cid:" << resID;
                rollbackCreateChannel(bCreateRenderPlayer);
                return MSP_ERR_NO_RESOURCE;
            }
        } else {
            MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
            rollbackCreateChannel(bCreateRenderPlayer);
            return MSP_ERR_FOR_OTHER_REASON;
        }

        if (0 != iUserWindowId) { // 使用 用户视频窗口,创建userWindowId和cid关系，后面如果使用userWindowId可转换为cid
            iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
            std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
            if (itMap != m_UserWindowId2CidMap.end()) {
                MSP_LOG_INFO << "[CreateVideoChannel] update cid, userWindowId:" << iUserWindowId << ", oldcid:" <<
                    itMap->second << " to newcid:" << resID;
                itMap->second = resID;
            } else {
                MSP_LOG_INFO << "[CreateVideoChannel] m_UserWindowId2CidMap insert userWindowId:" << iUserWindowId <<
                    ", resID:" << resID;
                m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(iUserWindowId, resID));
            }
        }

        MSP_LOG_INFO << __LINE__ << " " << param["mediaInfo"]["rtsSSrc"];
        if (!param["mediaInfo"]["rtsSSrc"].empty()) {
            UINT32 rtsSSrc = param["mediaInfo"]["rtsSSrc"].asUInt();
            VideoStream_RtpRtx video_rtp_rtx;
            video_rtp_rtx.rtprtx_ssrc = rtsSSrc;
            video_rtp_rtx.rtprtx_enable = 1;
            video_rtp_rtx.rtprtx_max_check_time = 1000;

            video_rtp_rtx.congestdelay_thd = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_congest_delay_thd", 50);
            video_rtp_rtx.sumjitter_param = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_sumjitter_param", 1);
            video_rtp_rtx.congestdelay_timer_thd = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_congest_delay_timer_thd", 100);
            video_rtp_rtx.congest_thd = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_congest_thd", 1000);
            video_rtp_rtx.congest_timer_thd = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_congest_timer_thd", 200);
            video_rtp_rtx.rtprtx_max_trans_time = lp_config_get_int(get_cfg(), "dcconf", "video_rtprtx_max_trans_time", 40);

            video_rtp_rtx.congAck = 1;
            video_rtp_rtx.congest_rr_interval = 1;
            video_rtp_rtx.congest_rtp_lost_num = 25;

            ch->SetVideoRtpRtxParam(video_rtp_rtx);
        }

        videoChannelMap.insert(MSP_RES_VC::value_type(resID, ch));
        auto vit = voiceChannelMap.find(resID);
        if (vit != voiceChannelMap.end()) {
            MspAudioChannel ach = vit->second->audioChannel;
            ach->closeRtpCheck();
        }
        if (WINDOW_MODE_TYPE == iMode)
            ((QtWindowRenderPlayer*)pVideoRenderPlayer)->SetPara(this, resID);
        else
            ((PushflowRenderPlayer *)pVideoRenderPlayer)->SetPara(this, resID);
    }
    catch (const std::exception &e) {
        MSP_LOG_ERROR << "[CreateVideoChannel] exception, what:" << e.what() << ", cid:" << resID;
        rollbackCreateChannel(bCreateRenderPlayer);
        return MSP_ERR_FOR_OTHER_REASON;
    }
    catch (...) {
        MSP_LOG_ERROR << "[CreateVideoChannel] unknown exception, cid:" << resID;
        rollbackCreateChannel(bCreateRenderPlayer);
        return MSP_ERR_FOR_OTHER_REASON;
    }

    MSP_LOG_INFO << "[CreateVideoChannel] success, cid:" << resID << ", mode:" << iMode
                 << ", videoChannelMap.size:" << videoChannelMap.size();

    return ret;
}

int MspServiceMedia::DeleteVideoChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    INT32 resID = param["resID"].asInt();
    rsp["resID"] = param["resID"];
    MSP_LOG_INFO << "[DeleteVideoChannel] enter, dst_resID:" << resID << ", videoChannelMap.size:" << videoChannelMap.size();

    auto chIt = videoChannelMap.find(resID);
    if (chIt == videoChannelMap.end()) {
        MSP_LOG_WARNING << "video channel: " << resID << " not exist";
        // 创建失败回滚/异常流程可能遗留wssflow端口映射，此处兜底释放，避免端口泄漏
        WsManager::getInstance()->ReleaseYuvSession(resID);
        AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    chIt->second->SetWindowShareParam("");
    if (!param["winReserve"].empty() && param["winReserve"].asBool()) {
        MSP_LOG_INFO << "[DeleteVideoChannel] winReserve, keep window, cid:" << resID;
        MspVideoChannel pReserveChannel = chIt->second;
        videoChannelMap.erase(chIt);
        // winReserve 只保留窗口，通道与播放器不再使用，释放 wssflow 监听端口，避免端口泄漏
        if (NULL != pReserveChannel) {
            pReserveChannel->TeardownVideo();
            delete pReserveChannel;
        }
        VideoRenderPlayer *pReservePlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
        if (NULL != pReservePlayer) {
            pReservePlayer->endPlay();
            VideoRenderPlayerManager_T.deleteVideoRenderPlayer(resID);
        }
        WsManager::getInstance()->ReleaseYuvSession(resID);
        return MSP_SUCCESS;
    }
    bool bNeedPostCloseMessage = true;
    CLOSEMSG *pCloseMSG = new CLOSEMSG();
    INT32 iUserWindowId = 0;
    if (!param["userWindowId"].empty()) {
        bNeedPostCloseMessage = false;
        iUserWindowId = param["userWindowId"].asInt();
        if (!param["isNeedDestroyWindow"].empty() &&
            true == param["isNeedDestroyWindow"].asBool()) { // 用户需要关闭用户自创视频窗口
            pCloseMSG->cmd = 20480;
            pCloseMSG->sessionId = id;
            pCloseMSG->userWindowId = iUserWindowId;
            pCloseMSG->windowHandle = -111;
            MSP_LOG_INFO << "[DeleteVideoChannel] CreateThread to release user window, cid:" << resID <<
                ", iUserWindowId:" << iUserWindowId;
        } else {                     // 用户自创视频窗口上的业务结束
            pCloseMSG->cmd = 196618; // StopUseUserWindow: 更新用户自创视频窗上绑定的cid为userWindowId
            pCloseMSG->sessionId = id;
            pCloseMSG->userWindowId = iUserWindowId;
            pCloseMSG->windowHandle = -111;
            MSP_LOG_INFO << "[DeleteVideoChannel] update winhandle and userWindowId binding, cid:" << resID <<
                ", iUserWindowId:" << iUserWindowId;
        }
        // V1121.11(P1): 关闭并检查线程句柄，避免线程句柄泄漏
        HANDLE hCloseMsgThread = CreateThread(NULL, 0, SendCloseMsgThread, pCloseMSG, 0, NULL);
        if (hCloseMsgThread != NULL) {
            CloseHandle(hCloseMsgThread);
        } else {
            MSP_LOG_ERROR << "[DeleteVideoChannel] CreateThread SendCloseMsgThread failed, err:" << GetLastError();
            delete pCloseMSG;
        }
    }
    std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.begin();
    while (itMap != m_UserWindowId2CidMap.end()) {
        if (itMap->second == (int)resID) {
            m_UserWindowId2CidMap.erase(itMap);
            break;
        }
        itMap++;
    }

    MspVideoProjector *videoProjector = dynamic_cast<MspVideoProjector *>(chIt->second->GetVideoRender64());
    if (videoProjector != NULL &&
        true == videoProjector->IsCreateVideoChannelCid(resID)) { // 主监控业务关闭
        int userPlayerNum = videoProjector->GetRenderPlayerNum(); // 获取存在路数
        // 清除videoChannelMap中复制videoChannel的缓存
        if (1 == userPlayerNum) { // 仅一路会话时结束媒体流
            MSP_LOG_INFO << "cid(" << resID << ") over video channel";
            MSP_LOG_INFO << "[DeleteVideoChannel] TeardownVideo begin, cid:" << resID;
            chIt->second->TeardownVideo();
            delete chIt->second;
            videoChannelMap.erase(chIt);
            MSP_LOG_INFO << "[DeleteVideoChannel] TeardownVideo end, cid:" << resID
                         << ", videoChannelMap.size:" << videoChannelMap.size();
        }

    } else { // 重复视频监控业务挂断
        MSP_LOG_INFO << "cid(" << resID << ") not create origin video channel";
        VideoRenderPlayer *pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
        bool bUninstalled = false;
        if (NULL != videoProjector && NULL != pVideoRenderPlayer) {
            bUninstalled = videoProjector->UninstallVideoRenderPlayer(resID, pVideoRenderPlayer);
        }
        if (true == bUninstalled) {
            MSP_LOG_INFO << "cid(" << resID << ") uninstall video render Player";
        } else {
            MSP_LOG_ERROR << "cid(" << resID << ") uninstall video render player failure, force release, cid:" << resID;
            // 兜底：未卸载成功或projector为空时，主动endPlay并释放wssflow端口，避免端口泄漏
            VideoRenderPlayer *pLeftPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
            if (NULL != pLeftPlayer) {
                pLeftPlayer->endPlay();
                VideoRenderPlayerManager_T.deleteVideoRenderPlayer(resID);
            }
            WsManager::getInstance()->ReleaseYuvSession(resID);
        }
        videoChannelMap.erase(chIt);
        MSP_LOG_INFO << "[DeleteVideoChannel] copy channel erased, cid:" << resID
                     << ", videoChannelMap.size:" << videoChannelMap.size();
    }

    if (true == bNeedPostCloseMessage) {
        MSP_LOG_INFO << "[DeleteVideoChannel] othersDeleteMspWindow cid:" << resID;
        AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
    }
    MSP_LOG_INFO << "[DeleteVideoChannel] exit, cid:" << resID;
    MSP_LOG_EXIT;
    return MSP_SUCCESS;
}

int MspServiceMedia::MspGetAudioVolume(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];
    MSP_LOG_INFO << "get Audio Gain: resID: " << resID << "";
    if (resID == -1) {
        Json::Value defValue;
        defValue["resID"] = param["resID"];
        defValue["number"] = "";
        defValue["default"] = globalVolume;
        rsp["AudioVolume"].append(defValue);
        MSP_LOG_WARNING << "voice channel:AudioVolume 1:" << globalVolume << "";
        MSP_RES_AC::iterator voiceIt;
        for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); ++voiceIt) {
            Json::Value tempJson;
            tempJson["resID"] = voiceIt->first;
            auto audioStruct = voiceIt->second;
            MspAudioChannel chs = audioStruct->audioChannel;
            tempJson["number"] = (audioStruct->callNumber);
            float tempVolume = log10(chs->GetPlaybackGainDB()) * 10.00;

            MSP_LOG_INFO << "GetAudioVolume 1:" << tempVolume;
            if (tempVolume < -29) {
                tempVolume = -29;
            }
            if (tempVolume > 10) {
                tempVolume = 10;
            }
            if (0 > tempVolume && -12 <= tempVolume) {
                tempVolume /= 1.5;
            } else if (-12 > tempVolume) {
                tempVolume = (tempVolume - 56.0) / 8.5;
            }
            float realVolume = (tempVolume + 10.0) * 5.0;
            int potValue = (realVolume - int(realVolume) > 0.9) ? 1 : 0;
            tempJson["Volume"] = (int)realVolume + potValue;
            rsp["AudioVolume"].append(tempJson);
        }
        return MSP_SUCCESS;
    }

    auto it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "getAudioGain: voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    Json::Value outVolume;
    outVolume["resID"] = param["resID"];
    auto audioStruct = it->second;
    MSP_LOG_WARNING << "callNumber: " << audioStruct->callNumber << "";
    outVolume["number"] = audioStruct->callNumber;
    MspAudioChannel ch = audioStruct->audioChannel;
    float tempVolume = ((float)log10(ch->GetPlaybackGainDB())) * 10.00;
    MSP_LOG_INFO << "GetAudioVolume: " << tempVolume;
    if (tempVolume < -29) {
        tempVolume = -29;
    }
    if (tempVolume > 10) {
        tempVolume = 10;
    }
    if (0 > tempVolume && -12 <= tempVolume) {
        tempVolume /= 1.5;
    } else if (-12 > tempVolume) {
        tempVolume = (tempVolume - 56.0) / 8.5;
    }
    float realVolume = (tempVolume + 10.0) * 5.0;
    int potValue = (realVolume - int(realVolume) > 0.9) ? 1 : 0;
    outVolume["Volume"] = (int)realVolume + potValue;
    rsp["AudioVolume"] = outVolume;
    return MSP_SUCCESS;
}


int MspServiceMedia::MspSetAudioVolume(Json::Value &param, Json::Value &rsp)
{
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];
    rsp["peerID"] = param["peerID"];
    int newVolume = 0;
    if (!param["newVolume"].empty()) {
        newVolume = param["newVolume"].asInt();
    } else {
        return MSP_ERR_INVALID_PARAM;
    }

    if (newVolume < 0) {
        newVolume = 0;
    }

    if (newVolume > 100) {
        newVolume = 100;
    }

    rsp["newVolume"] = newVolume;

    float totalVolume = ((float)newVolume) / 5.0 - 10.0;
    if (0 > totalVolume && -8 <= totalVolume) {
        totalVolume *= 1.5;
    } else if (-8 > totalVolume) {
        totalVolume = (totalVolume + 8.0) * 7.0 + totalVolume * 1.5;
    }
    MSP_LOG_INFO << "set Audio Volume: resID: " << resID << " newGain:" << newVolume << " volume_set_db_gain:" <<
        totalVolume;

    if (resID == -1) {
        // 將所有的音量全部設置,設置成全局變量，為後面的音量設置
        for (auto audioIt = voiceChannelMap.begin(); audioIt != voiceChannelMap.end(); ++audioIt) {
            auto audioStruct = audioIt->second;
            MspAudioChannel ch = audioStruct->audioChannel;

            ch->SetPlaybackGainDB(totalVolume);
        }
        globalVolume = newVolume;
        return MSP_SUCCESS;
    }

    auto it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    auto audioStruct = it->second;
    MspAudioChannel ch = audioStruct->audioChannel;

    ch->SetPlaybackGainDB(totalVolume);

    return MSP_SUCCESS;
}

int MspServiceMedia::MspAssignSoundCard(Json::Value &param, Json::Value &rsp)
{
    DeviceInfo deviceInfo;

    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    string number = param["number"].asCString();
    rsp["number"] = param["number"];

    if (param["mediaInfo"]["outputDev"].type() != Json::nullValue) {
        deviceInfo.outputDevInfo = param["mediaInfo"]["outputDev"].asCString();
        rsp["mediaInfo"]["outputDev"] = param["mediaInfo"]["outputDev"];
    }

    if (param["mediaInfo"]["inputDev"] != Json::nullValue) {
        deviceInfo.inputDevInfo = param["mediaInfo"]["inputDev"].asCString();
        rsp["mediaInfo"]["inputDev"] = param["mediaInfo"]["inputDev"];
    }
    MSP_LOG_INFO << "Assign SoundCard: resID: " << resID << " ,number:" << number << ",outputDev:" <<
        deviceInfo.outputDevInfo << ",inputDev:" << deviceInfo.inputDevInfo;

    // 这里是要将number，input，output都要放到一个集合里面，output和input必须有一个
    // 这个需要判断一下传进来的声卡名称的正确性。


    if (deviceInfo.inputDevInfo.empty() && deviceInfo.outputDevInfo.empty()) {
        return MSP_ERR_INVALID_PARAM;
    }

    // 把之前的list中存的声卡信息给清空,重新获取保存
    CopyCardInfoToList();

    if (!deviceInfo.outputDevInfo.empty()) {
        bool isOuputExist = false;
        OUTPUT_LIST::iterator outIt;
        for (outIt = output_list.begin(); outIt != output_list.end(); ++outIt) {
            if (strncmp(*outIt, deviceInfo.outputDevInfo.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
                isOuputExist = true;
                break;
            }
        }
        if (!isOuputExist) {
            return MSP_ERR_INVALID_PARAM;
        }
    }

    if (!deviceInfo.inputDevInfo.empty()) {
        bool isInputExist = false;
        INPUT_LIST::iterator inIt;
        for (inIt = input_list.begin(); inIt != input_list.end(); ++inIt) {
            if (strncmp(*inIt, deviceInfo.inputDevInfo.c_str(), MEDIA_SDK_MAX_DEV_NAME) == 0) {
                isInputExist = true;
                break;
            }
        }
        if (!isInputExist) {
            return MSP_ERR_INVALID_PARAM;
        }
    }

    if (resID == -1) {
        if (number.size() == 0) {
            return MSP_ERR_INVALID_PARAM;
        }

        soundDeviceMap[number] = deviceInfo;
        MSP_LOG_INFO << "MspAssignSoundCard deviceList speaker=" << deviceInfo.outputDevInfo << ", mic=" <<
            deviceInfo.inputDevInfo;
        MSP_LOG_INFO << "soundCardMap " << soundDeviceMap.size();

        return MSP_SUCCESS;
    }

    MSP_RES_AC::iterator it = voiceChannelMap.find(resID);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_WARNING << "voice channel: " << resID << " not exist";
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    auto audioStruct = it->second;
    MspAudioChannel ch = audioStruct->audioChannel;
    if (!deviceInfo.outputDevInfo.empty()) {
        bool isChangeSpeaker = ch->ChangeSpeaker(deviceInfo.outputDevInfo.c_str());
        MSP_LOG_INFO << "707 isChangeSpeaker:" << isChangeSpeaker;
    }
    if (!deviceInfo.inputDevInfo.empty()) {
        bool isChangeMic = ch->ChangeMic(deviceInfo.inputDevInfo.c_str());
        MSP_LOG_INFO << "711 isChangeMic:" << isChangeMic;
    }

    return MSP_SUCCESS;
}

int MspServiceMedia::MspQuerySoundDevice(Json::Value &param, Json::Value &rsp)
{
    rsp["assignList"].append(Json::nullValue);
    rsp["assignList"].clear();

    for (auto it = soundDeviceMap.begin(); it != soundDeviceMap.end(); ++it) {
        Json::Value sounds;
        sounds["number"] = Json::Value(it->first);
        auto info = it->second;
        sounds["mediaInfo"]["outputDev"].append(Json::Value(info.outputDevInfo));
        sounds["mediaInfo"]["inputDev"].append(Json::Value(info.inputDevInfo));
        rsp["assignList"].append(sounds);
    }
    return MSP_SUCCESS;
}

int MspServiceMedia::MspDialAgain(Json::Value &param, Json::Value &rsp)
{
    rsp["resID"] = param["resID"];
    rsp["functionCode"] = param["functionCode"];
    if (param["functionCode"].empty()) {
        MSP_LOG_ERROR << "Find no functionCode in param";
        return MSP_ERR_INVALID_PARAM;
    }
    if (param["resID"].empty()) {
        MSP_LOG_ERROR << "Find no resID in param";

        return MSP_ERR_INVALID_PARAM;
    }

    std::string functionCode = param["functionCode"].asCString();
    if (functionCode.empty()) {
        MSP_LOG_ERROR << "Empty functionCode ";

        return MSP_ERR_INVALID_PARAM;
    }
    INT64 resId = param["resID"].asInt64();
    auto it = voiceChannelMap.find(resId);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_ERROR << "Find no channel matched resId " << resId;

        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    auto audioStruct = it->second;
    auto channel = audioStruct->audioChannel;
    if (NULL == channel) {
        MSP_LOG_ERROR << "Channel is null pointer with resId " << resId;

        return MSP_ERR_RESOURCE_NOT_EXIST;
    }

    // 2019/06/27 据许钢召 WX223178
    // 1. 入参就是字符 2.同步调用 3.返回值都是0无需处理，对于调用方而言不存在异常和失败

    // 2019/07/02 从现象来看media_sdk处理有问题，一次只接受一个字符
    char c = functionCode[0];
    if ((c < '0' || c > '9') && c != '#' && c != '*') {
        return MSP_ERR_INVALID_PARAM;
    }

    int dtmfRes = channel->Send_DTMF(c);
    MSP_LOG_INFO << "Call Send_DTMF result " << dtmfRes;
    if (dtmfRes != 0) {
        return MSP_DEFAULT_ERROR;
    }

    return MSP_SUCCESS;
}

int MspServiceMedia::ReleaseAllChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);

    MSP_LOG_INFO << "ReleaseAllChannel" << " start";

    MSP_RES_AC::iterator voiceIt;

    for (voiceIt = voiceChannelMap.begin(); voiceIt != voiceChannelMap.end(); ++voiceIt) {
        MSP_LOG_INFO << "voiceIt.first = " << voiceIt->first;
        MspAudioChannel ch = voiceIt->second->audioChannel;
        ch->TeardownAudio();
        voiceChannelMap.erase(voiceIt);
        delete ch;
    }

    MSP_LOG_INFO << "ReleaseAllChannel videoChannelMap.size =" << videoChannelMap.size() << "";

    MSP_RES_VC::iterator videoIt;
    for (videoIt = videoChannelMap.begin(); videoIt != videoChannelMap.end(); ++videoIt) {
        MspVideoChannel ch = videoIt->second;
        MSP_LOG_INFO << "ReleaseAllChannel begin, cid:" << videoIt->first
                     << ", videoChannelMap.size:" << videoChannelMap.size();
        MspVideoProjector *videoProjector = dynamic_cast<MspVideoProjector *>(videoIt->second->GetVideoRender64());
        if (NULL != videoProjector &&
            true == videoProjector->IsCreateVideoChannelCid(videoIt->first)) { // 主监控业务关闭时才关闭媒体流
            ch->TeardownVideo();
            delete ch;
            MSP_LOG_INFO << "ReleaseAllChannel teardown done, cid:" << videoIt->first;
            // 清除videoChannelMap中复制videoChannel的缓存
            auto itVideoChMap = videoChannelMap.begin();
            while (itVideoChMap != videoChannelMap.end()) {
                if (videoIt->first != itVideoChMap->first && videoIt->second == itVideoChMap->second) {
                    MSP_LOG_INFO << "delete copy videoChannel from videoChannelMap, copy_cid:" << itVideoChMap->first;
                    videoChannelMap.erase(itVideoChMap++);
                    continue;
                }
                itVideoChMap++;
            }
        } else { // 重复视频监控业务挂断
			ch->SetWindowShareParam("");
            MSP_LOG_INFO << "cid(" << videoIt->first << ") not create origin video channel";
            VideoRenderPlayer *pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(videoIt->first);
            if (NULL != pVideoRenderPlayer &&
                videoProjector->UninstallVideoRenderPlayer(videoIt->first, pVideoRenderPlayer)) {
                MSP_LOG_INFO << "cid(" << videoIt->first << ") uninstall video render Player";
            } else {
                MSP_LOG_ERROR << "cid(" << videoIt->first << ") uninstall video render player failure !";
            }
        }
        videoChannelMap.erase(videoIt);
    }

    m_UserWindowId2CidMap.clear();
    CLOSEMSG *pCloseMSG = new CLOSEMSG();
    pCloseMSG->cmd = 20480; // 销毁所有自创视频窗
    pCloseMSG->sessionId = id;
    pCloseMSG->userWindowId = -1;
    pCloseMSG->windowHandle = 0;
    // V1121.11(P1): 关闭并检查线程句柄，避免线程句柄泄漏
    HANDLE hCloseMsgThread = CreateThread(NULL, 0, SendCloseMsgThread, pCloseMSG, 0, NULL);
    if (hCloseMsgThread != NULL) {
        CloseHandle(hCloseMsgThread);
    } else {
        MSP_LOG_ERROR << "[ReleaseAllChannel] CreateThread SendCloseMsgThread failed, err:" << GetLastError();
        delete pCloseMSG;
    }
    AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(-1);
    WsManager::getInstance()->DeleteAllYuvListener();
    std::map<INT64, unsigned char *>::iterator itMap = m_CidAudioBroadcastBufferMap.begin();
    if (itMap != m_CidAudioBroadcastBufferMap.end()) {
        MSP_LOG_INFO << "cid AudioBroadcastBuffer Map erase, cid=" << itMap->first;
        free(itMap->second);
        m_CidAudioBroadcastBufferMap.erase(itMap++);
    }
	asyncSendIsRuning = false; // 结束 发送透传媒体流 线程
    MSP_LOG_INFO << "ReleaseAllChannel end";
    return MSP_SUCCESS;
}

int MspServiceMedia::ShowWindowOnTop(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "invalid ShowWindowOnTop";
    return MSP_SUCCESS;
}

int MspServiceMedia::Snapshot(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "Snapshot";

    rsp["cid"] = param["cid"];
    rsp["SnapshotPath"] = param["SnapshotPath"];
    rsp["SnapshotFormat"] = param["SnapshotFormat"]; // jpg bmp

    INT64 cid = param["cid"].asInt64();
    std::string snapshotPath = param["SnapshotPath"].asString();
    std::string snapshotFormat = param["SnapshotFormat"].asString();
    MSP_LOG_INFO << "MspServiceMedia::Snapshot SnapshotPath:" << snapshotPath << ", snapshotFormat:" << snapshotFormat;

    VideoRenderPlayer *videoRender = VideoRenderPlayerManager_T.getVideoRenderPlayer(cid);
    if (videoRender == NULL) {
        MSP_LOG_ERROR << "videoRender is NULL";
        return MSP_ERR_RESOURCE_EXIST;
    }

    MSP_LOG_INFO << "MspServiceMedia::Snapshot start+++++++++++++++";
    return videoRender->snapshot(snapshotPath, snapshotFormat);
}

VoiceChannelMS2 *MspServiceMedia::GetVoiceChannel(int cid)
{
    auto it = voiceChannelMap.find(cid);
    if (it == voiceChannelMap.end()) {
        MSP_LOG_ERROR << "Find no channel matched cid " << cid;

        return NULL;
    }

    auto audioStruct = it->second;
    auto channel = audioStruct->audioChannel;
    if (NULL == channel) {
        MSP_LOG_ERROR << "Channel is null pointer with cid " << cid;

        return NULL;
    }

    return channel;
}

VideoChannelMS2 *MspServiceMedia::GetVideoChannel(int cid)
{
    auto it = videoChannelMap.find(cid);

    if (it == videoChannelMap.end()) {
        MSP_LOG_WARNING << "GetVideoChannel Find no channel matched cid " << cid;
        return NULL;
    }

    auto videoChanel = it->second;
    if (NULL == videoChanel) {
        MSP_LOG_ERROR << "Channel is null pointer with cid " << cid;

        return NULL;
    }

    return videoChanel;
}

int MspServiceMedia::StartLocalRecord(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "StartLocalRecord";

    rsp["cid"] = param["cid"];
    rsp["Type"] = param["Type"];
    MSISDN64 iUserID;
    MSISDN64 iPeerID;
    INT64 cid = param["cid"].asInt64();
    char useridBuf[128] = {0};
    
    auto pVideoChanel = GetVideoChannel(cid);
    auto pAudioChannel = GetVoiceChannel(cid);
    if (!pVideoChanel) {
        if (!pAudioChannel) {
            return MSP_ERR_RESOURCE_NOT_EXIST;
        }
        pAudioChannel->GetUser(iUserID, iPeerID);
    } else {
        pVideoChanel->GetUser(iUserID, iPeerID);
    }
    sprintf_s(useridBuf, sizeof(useridBuf),"%lld", iUserID);
    MSP_LOG_INFO << "[StartLocalRecord] userID: " << useridBuf;
    int freeSpace = getRecordMinDiskCap() * S_UNIT_CONVERSION_VALUE;
    std::string RecFile = getRecordPath(useridBuf);
    if (RecFile.empty()) {
        return MSP_ERR_INVALID_PATH;
    }
    int type = param["Type"].asInt();

    int maxSize = 256 * 1024 * 1024; // 默认值
    bool autoDelete = true;

    if (!param["autoDelete"].empty()) {
        autoDelete = param["autoDelete"].asBool();
    }

    if (autoDelete) {
        if(!(AppContext_T.SetDiskFreeSpacesSufficient(RecFile.c_str(), freeSpace))){
            MSP_LOG_ERROR << "autoDelete :Insufficient hard disk space";
            return MSP_ERR_DISKFREESPACES_INSUFFICIENT;
        }
    }

    long long freeSpaceMB = AppContext_T.GetDiskFreeSpaces(RecFile);
    if (freeSpaceMB  <= freeSpace) {
        MSP_LOG_ERROR << "Insufficient hard disk space";
        return MSP_ERR_DISKFREESPACES_INSUFFICIENT;
    }

    if( 0 != AppContext_T.CheckDirRWPermission(RecFile.c_str(), RecFile.length(), 6)) {
        MSP_LOG_ERROR << "Insufficient read and write permissions.";
        return MSP_ERR_INVALID_PERMISSION;
    }

    MSP_LOG_INFO << "MspServiceMedia::StartLocalRecord cid:" << cid << ", RecFile:" << RecFile << ", type:" << type;
    switch (type) 
    {
        case P2P:
        case GROUPCALL:
        {
            std::string groupNum = "";
            if (!pAudioChannel || pVideoChanel) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            groupNum = pAudioChannel->getGroupNumber();
            MSP_LOG_INFO << "MspServiceMedia::StartLocalRecord cid:" << cid << ", groupNum:" << groupNum << ", type:" << type;
            if (GROUPCALL == type && "" == groupNum) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            } else if (P2P == type && "" != groupNum) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            pAudioChannel->amrAudioRecordStart(RecFile, type);
            break;
        }
        case VIDEOMONITOR:
        case VIDEOP2P:
        {
            int iVideoType = 0;
            if (!pVideoChanel) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            iVideoType = pVideoChanel->GetVideoType();
            if (VIDEOMONITOR == type && 0 != iVideoType) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            if ((VIDEOP2P == type) && 1 != iVideoType) {
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            pVideoChanel->StartRecording(GetVoiceChannel(cid), type, maxSize);
            break;
        }
        case WINDOW: {
            int tmpType = 0;
            int iVideoType = 0;
            iVideoType = pVideoChanel->GetVideoType();
            if (iVideoType == 0) {
                tmpType = 2;
            } else {
                tmpType = 3;
            }

            pVideoChanel->StartRecording(GetVoiceChannel(cid), tmpType, maxSize);

            break;
        }
        default :
        {
            MSP_LOG_INFO << "StartLocalRecord::Type invalid ";
            return MSP_ERR_INVALID_PARAM;
        }
    }

    return MSP_SUCCESS;
}

int MspServiceMedia::StopLocalRecord(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "StopLocalRecord";

    rsp["cid"] = param["cid"];

    INT64 cid = param["cid"].asInt64();
    bool exist = false;

    auto videoChanel = GetVideoChannel(cid);
    if (!videoChanel) {
        exist = false;
    } else {
        videoChanel->StopRecording();
        return MSP_SUCCESS;
    }

    auto channel = GetVoiceChannel(cid);
    if (channel) {
        channel->amrAudioRecordStop();
        exist = true;
    } else {
        exist = false;
    }
    
    return (exist ? MSP_SUCCESS : MSP_ERR_RESOURCE_NOT_EXIST);
}

int MspServiceMedia::GetVideoBitrate(Json::Value &param, Json::Value &rsp)
{
    MSP_LOG_INFO << "GetVideoBitrate";
    rsp["cid"] = param["cid"];
    INT64 cid = param["cid"].asInt64();

    auto it = videoChannelMap.find(cid);

    if (it == videoChannelMap.end()) {
        MSP_LOG_WARNING << "[GetVideoBitrate] Find no channel matched cid " << cid;
        return NULL;
    }

    auto videoChanel = it->second;
    if (NULL == videoChanel) {
        MSP_LOG_ERROR << "[GetVideoBitrate] Channel is null pointer with cid " << cid;
        return NULL;
    }
    float fBitRate = videoChanel->GetVideoBitrate();
    INT64 iBitRate = (INT64)fBitRate;
    rsp["BitRate"] = iBitRate;
    int iPlayVideoType = videoChanel->GetVidePalyload();
    rsp["VideoType"] = iPlayVideoType;
    return MSP_SUCCESS;
}

int MspServiceMedia::SetVideoFmtType(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    MSP_LOG_INFO << "Entry SetVideoFmtType param:" << param;
    INT64 resID = param["resID"].asInt64();
    rsp["resID"] = param["resID"];

    INT32 iWidth = param["width"].asInt();
    INT32 iHeight = param["height"].asInt();

    VideoRenderPlayer *videoRender = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
    MSP_LOG_INFO << "[SetVideoFmtType] cid:" << resID << ", width:" << iWidth << ", height:" << iHeight
                 << ", videoRender:" << (videoRender ? "found" : "null");
    std::string fmtType = "TIN"; // 支持CIF QCIF D1 720P 1080P
    if (videoRender != NULL && WSSFLOW_MODE_TYPE == videoRender->getPlayerType()) {
        ((PushflowRenderPlayer *)videoRender)->setFmtType(fmtType, iWidth, iHeight);

		auto ch = GetVideoChannelPtr(resID);
		if (ch)
		{
			char args[16];
			snprintf(args, sizeof(args), "%d:%d", iWidth, iHeight);
			MSP_LOG_INFO << "[SetVideoFmtType] ScaleReinit start, cid:" << resID << ", args:" << args;
			bool isSwitchWindow = ch->IsSwitchWindow();
			ch->ScaleReinit(args, isSwitchWindow);
			MSP_LOG_INFO << "[SetVideoFmtType] ScaleReinit end, cid:" << resID;
		}
    } else {
        MSP_LOG_WARNING << "[SetVideoFmtType] videoRender not found or not wssflow mode, cid:" << resID;
    }
    MSP_LOG_INFO << "Leave SetVideoFmtType rsp:" << rsp;

    return MSP_SUCCESS;
}

bool MspServiceMedia::GetCid(Json::Value &root)
{
    INT32 iUserWindowId = 0;
    INT32 cid = 0;
    if (root["param"]["resID"].empty() && root["param"]["cid"].empty()) { // 如果使用userWindowId调用接口，先转换为cid
        if (root["param"]["userWindowId"].empty()) {
            MSP_LOG_WARNING << "[GetCid] failure, userWindowId and resID both null.";
            return false;
        }
        iUserWindowId = root["param"]["userWindowId"].asInt();
        std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
        if (itMap != m_UserWindowId2CidMap.end()) {
            cid = itMap->second;
            MSP_LOG_INFO << "[GetCid] success, userWindowId:" << iUserWindowId << " get cid:" << cid;
            root["param"]["resID"] = cid;
            root["param"]["cid"] = cid;
            root["param"].removeMember("userWindowId"); // 因为media模块没有单独传userWindowId的接口
        } else {
            MSP_LOG_ERROR << "[GetCid] failure, input userWindowId:" << iUserWindowId << " not find the cid.";
        }
    } else if (!root["param"]["resID"].empty()) {
        iUserWindowId = root["param"]["resID"].asInt();
        if (2000000001 <= iUserWindowId) {
            std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
            if (itMap != m_UserWindowId2CidMap.end()) {
                cid = itMap->second;
                root["param"]["resID"] = cid;
                MSP_LOG_INFO << "[GetCid] success, input resID is userWindowId:" << iUserWindowId << " get cid:" << cid;
            }
        }
    } else if (!root["param"]["cid"].empty()) {
        iUserWindowId = root["param"]["cid"].asInt();
        if (2000000001 <= iUserWindowId) {
            std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
            if (itMap != m_UserWindowId2CidMap.end()) {
                cid = itMap->second;
                root["param"]["cid"] = cid;
                MSP_LOG_INFO << "[GetCid] success, input cid is userWindowId:" << iUserWindowId << " get cid:" << cid;
            }
        }
    }
    return true;
}

int MspServiceMedia::CopyVideoChannel(Json::Value &param, Json::Value &rsp)
{
    boost::mutex::scoped_lock guard(mutexRes);
    INT64 resID = 0;
    INT32 iWidth = param["mediaInfo"]["width"].asInt();
    INT32 iHeight = param["mediaInfo"]["height"].asInt();
    int videoResizeMode = param["mediaInfo"]["videoResizeMode"].asInt();
    MSP_LOG_INFO << "-------------  CopyVideoChannel videoResizeMode:" << videoResizeMode;
    bool bVideoConfLocalWindow = true;
    int ret = 0;
    long long user = 0;
    long long peerUser = 0;
    INT32 iUserWindowId = 0;

    if (param["mediaInfo"].isMember("user")) {
        user = stringToLL(param["mediaInfo"]["user"].asString());
    }
    if (param["mediaInfo"].isMember("peerUser")) {
        peerUser = stringToLL(param["mediaInfo"]["peerUser"].asString());
    }
    if (param["mediaInfo"].isMember("videoConfLocalWindow")) {
        bVideoConfLocalWindow = param["mediaInfo"]["videoConfLocalWindow"].asBool();
    }
    if (!param["mediaInfo"]["userWindowId"].empty()) {
        iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
    }
    if (!param["resID"].empty()) {
        resID = param["resID"].asInt();
    }

    MSP_LOG_INFO << "[CopyVideoChannel] resID:" << resID << ", user:" << user << ", peerUser:" << peerUser <<
        ", userWindowId:" << iUserWindowId << ", videoConfLocalWindow:" << bVideoConfLocalWindow;
    MSP_LOG_INFO << "[CopyVideoChannel] enter, videoChannelMap.size:" << videoChannelMap.size();

    int iMode = WINDOW_MODE_TYPE;
    if (param["mediaInfo"].isMember("mode")) {
        std::string modeValue = param["mediaInfo"]["mode"].asString();
        if (modeValue == std::string("wssflow")) {
            iMode = WSSFLOW_MODE_TYPE;
        } else if (modeValue == std::string("window")) {
            iMode = WINDOW_MODE_TYPE;
        }
    }

    rsp["resID"] = param["resID"];
    bool recvOnly = true;


    auto itMap = videoChannelMap.begin();
    MspVideoChannel pExistVideoChannel = NULL;
    while (itMap != videoChannelMap.end()) {
        long long eUser, ePeerUser;
        pExistVideoChannel = itMap->second;
        pExistVideoChannel->GetUser(eUser, ePeerUser);
        if (ePeerUser == peerUser && eUser == user) {
            videoChannelMap.insert(MSP_RES_VC::value_type(resID, pExistVideoChannel));
            MSP_LOG_INFO << "[CopyVideoChannel] VideoChannelMS2 already exist, cid:" << resID << ", oldcid:" <<
                itMap->first;
            break;
        }
        pExistVideoChannel = NULL;
        itMap++;
    }
    if (NULL == pExistVideoChannel) {
        MSP_LOG_WARNING << "[CopyVideoChannel] VideoChannelMS2 not exist, cid:" << resID;
        return MSP_ERR_RESOURCE_EXIST;
    }


    INT64 windHandle = NULL;
    windHandle = param["winHandle"].asInt64();
    VideoRenderPlayer *pVideoRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
    std::string fmt = "CIF"; // 支持CIF QCIF D1 720P 1080P
    if (!param["mediaInfo"]["fmt"].empty()) {
        fmt = param["mediaInfo"]["fmt"].asCString();
    }
    int openfilter = pExistVideoChannel->GetVideoOpenFilter();
    if (NULL == pVideoRenderPlayer) {
        pVideoRenderPlayer = VideoRenderPlayerManager::CreateVideoRenderPlayer(iMode, resID, user, peerUser);
        if (NULL == pVideoRenderPlayer) {
            MSP_LOG_ERROR << "[CopyVideoChannel] create VideoRenderPlayer failed, cid:" << resID;
            videoChannelMap.erase(resID);
            WsManager::getInstance()->ReleaseYuvSession(resID);
            AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
            return MSP_ERR_NO_RESOURCE;
        }
        pVideoRenderPlayer->setOpenfilter(openfilter);
        pVideoRenderPlayer->setVideoResizeMode(videoResizeMode);
        VideoRenderPlayerManager_T.addVideoRenderPlayer(resID, pVideoRenderPlayer);
        MSP_LOG_INFO << "Create new VideoRenderPlayer, cid:" << resID;
    } else {
        MSP_LOG_INFO << "get exist VideoRenderPlayer, cid:" << resID;
    }
    MspVideoProjector *videoRender = dynamic_cast<MspVideoProjector *>(pExistVideoChannel->GetVideoRender64());
    if (videoRender != NULL) {
        if (WSSFLOW_MODE_TYPE == iMode) {
            std::string fmtType = param["mediaInfo"]["fmtType"].asString();
            MSP_LOG_INFO << "setFmtType=" << fmtType;
            ((PushflowRenderPlayer *)pVideoRenderPlayer)->setFmtType(fmtType, iWidth, iHeight);
        } else if (WINDOW_MODE_TYPE == iMode) {
            ((QtWindowRenderPlayer *)pVideoRenderPlayer)->CreatePlayDrive((HWND)windHandle, bVideoConfLocalWindow);
			((QtWindowRenderPlayer*)pVideoRenderPlayer)->SetWindowSize(iWidth, iHeight);
        }
        pVideoRenderPlayer->setShowVideoConfLocalWindowFlag(bVideoConfLocalWindow);
        // 给resID业务的放映机安装播放器
        if (false == videoRender->InstallVideoRenderPlayer(resID, pVideoRenderPlayer)) {
            MSP_LOG_ERROR << "[CopyVideoChannel] InstallVideoRenderPlayer failed, cid:" << resID;
            videoChannelMap.erase(resID);
            VideoRenderPlayer *pLeftPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer(resID);
            if (NULL != pLeftPlayer) {
                pLeftPlayer->endPlay();
                VideoRenderPlayerManager_T.deleteVideoRenderPlayer(resID);
            }
            WsManager::getInstance()->ReleaseYuvSession(resID);
            AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
            return MSP_ERR_NO_RESOURCE;
        }
        pVideoRenderPlayer->startPlay();
    } else {
        MSP_LOG_ERROR << "not find MspVideoProjector object of cid:" << resID;
        // 通道映射与播放器已创建，失败时回滚并释放遗留的wssflow端口占用
        videoChannelMap.erase(resID);
        if (NULL != pVideoRenderPlayer) {
            pVideoRenderPlayer->endPlay();
            VideoRenderPlayerManager_T.deleteVideoRenderPlayer(resID);
        }
        WsManager::getInstance()->ReleaseYuvSession(resID);
        AppContext_T.GetVideoWindowMgr()->othersDeleteMspWindow(resID);
        return MSP_ERR_INVALID_FILE_NOT_EXIST;
    }

    if (0 != iUserWindowId) { // 使用用户视频窗口,创建userWindowId和cid关系，后面如果使用userWindowId可转换为cid
        iUserWindowId = param["mediaInfo"]["userWindowId"].asInt();
        std::map<int, int>::iterator itMap = m_UserWindowId2CidMap.find(iUserWindowId);
        if (itMap != m_UserWindowId2CidMap.end()) {
            MSP_LOG_INFO << "[CreateVideoChannel] update cid, userWindowId:" << iUserWindowId << ", oldcid:" <<
                itMap->second << " to newcid:" << resID;
            itMap->second = resID;
        } else {
            MSP_LOG_INFO << "[CreateVideoChannel] m_UserWindowId2CidMap insert userWindowId:" << iUserWindowId <<
                ", resID:" << resID;
            m_UserWindowId2CidMap.insert(std::map<int, int>::value_type(iUserWindowId, resID));
        }
    }

	if (WINDOW_MODE_TYPE == iMode)
		((QtWindowRenderPlayer*)pVideoRenderPlayer)->SetPara(this, resID);
	else
		((PushflowRenderPlayer *)pVideoRenderPlayer)->SetPara(this, resID);

    MSP_LOG_INFO << "[CopyVideoChannel] success, cid:" << resID << ", videoChannelMap.size:" << videoChannelMap.size();
    return ret;
}

void MspServiceMedia::SetBid(int bid)
{
    MspServiceMedia::m_bid = bid;
}

int MspServiceMedia::SetLocalRecordParam(Json::Value &param, Json::Value &rsp)
{
    std::string path = "";
    long long freeSpace = 0;
    static int GB_TO_MB = 1024;
    if (param.isMember("localRecordPath")) {
        path = param["localRecordPath"].asString();
    }
    MSP_LOG_INFO << "SetLocalRecordParam::localRecordPath:" << path;
    setLocalRecordParam(path.c_str());
    int diskCap = 0;
    if (param.isMember("localRecordMinDiskCap")) {
        diskCap = param["localRecordMinDiskCap"].asInt();
    } else {
        diskCap = 5;
    }
    MSP_LOG_INFO << "SetLocalRecordParam::localRecordMinDiskCap:" << diskCap;
    // 获取磁盘剩余空间
    freeSpace = AppContext_T.GetDiskFreeSpaces(path);
    if (freeSpace < diskCap * GB_TO_MB) {
        MSP_LOG_ERROR << "setRecordMinDiskCap failed: Actual free disk space is insufficient";
        return MSP_ERR_INVALID_PARAM;
    }
    setRecordMinDiskCap(diskCap);
    return MSP_SUCCESS;
}
int MspServiceMedia::StartVideoRotate(Json::Value& param, Json::Value& rsp)
{
	int64_t cid = param["cid"].asInt();
	MSP_LOG_INFO << "StartVideoRotate, cid " << cid;
	std::string direction = param["direction"].asString();
	MSP_LOG_INFO << "StartVideoRotate, direction " << direction;
	auto it = videoChannelMap.find(cid);
	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "StartVideoRotate, can't find cid: " << cid;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	int para = atoi(direction.c_str());
	MSP_LOG_INFO << "StartVideoRotate, para " << para;
	if (0 != it->second->VideoRorate(para)) {
		MSP_LOG_ERROR << "StartVideoRotate failed";
		rsp["cid"] = cid;
		rsp["result"] = -1;
		return -1;
	}
	rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = cid;
	return MSP_SUCCESS;
}

int MspServiceMedia::SwitchWindow(Json::Value& param, Json::Value& rsp)
{
    MSP_LOG_INFO << "SwitchWindow entry.";
    // cid is passed as a string in the request param
    if (!param["cid"].isString())
    {
        MSP_LOG_WARNING << "SwitchWindow, invalid param, cid is not a string, session id:" << id;
        rsp["result"] = MSP_ERR_INVALID_PARAM;
        return MSP_ERR_INVALID_PARAM;
    }
    std::string strCid = param["cid"].asString();
    long long cid = atoll(strCid.c_str());
    if (cid <= 0)
    {
        MSP_LOG_WARNING << "SwitchWindow, invalid cid:" << strCid << ", session id:" << id;
        rsp["result"] = MSP_ERR_INVALID_PARAM;
        return MSP_ERR_INVALID_PARAM;
    }
    boost::mutex::scoped_lock guard(mutexRes);
    VideoChannelMS2* pVideoChannel = GetVideoChannelPtr((int)cid);
    if (NULL == pVideoChannel)
    {
        MSP_LOG_WARNING << "SwitchWindow, video channel not exist, cid:" << cid << ", session id:" << id;
        rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    bool bSwitchWindow = pVideoChannel->SwitchWindow();
    VideoRenderPlayer* pRenderPlayer = VideoRenderPlayerManager_T.getVideoRenderPlayer((int)cid);
    if (NULL == pRenderPlayer)
    {
        MSP_LOG_WARNING << "SwitchWindow, video render player not exist, cid:" << cid << ", session id:" << id;
        rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }
    pRenderPlayer->switchWindow(bSwitchWindow);
    MSP_LOG_INFO << "SwitchWindow success, cid:" << cid << ", session id:" << id;
    rsp["result"] = MSP_SUCCESS;
    return MSP_SUCCESS;
}

int MspServiceMedia::SetVideoResizeMode(Json::Value& param, Json::Value& rsp)
{
	int64_t cid = param["cid"].asInt();
	MSP_LOG_INFO << "SetVideoResizeMode, cid " << cid;
	std::string mode = param["mode"].asString();
	MSP_LOG_INFO << "SetVideoResizeMode, mode " << mode;
	auto it = videoChannelMap.find(cid);
	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "SetVideoResizeMode, can't find cid: " << cid;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	int para = atoi(mode.c_str());
	MSP_LOG_INFO << "SetVideoResizeMode, para " << para;
	if (0 != it->second->SetVideoResizeMode(para)) {
		MSP_LOG_ERROR << "SetVideoResizeMode failed";
		rsp["cid"] = cid;
		rsp["result"] = -1;
		return -1;
	}
	rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = cid;
	return MSP_SUCCESS;
}

int MspServiceMedia::StartWindowShare(Json::Value& param, Json::Value& rsp)
{
    int64_t cid = param["cid"].asInt();
    std::string strWindowName;
	bool isExist = false;
    if (param.isMember("windowName")) 
	{
        strWindowName = param["windowName"].asString();
    } 
	else 
	{
        strWindowName = "desktop1";
    }

	std::vector<std::string> vecWindowNames;
	EnumWindows(EnumWindowsProc, reinterpret_cast<LPARAM>(&vecWindowNames));
	string gbk_windowname;
	for (auto item : vecWindowNames)
	{
		gbk_windowname = item;
		if (string_To_UTF8(item) == strWindowName)
		{
			isExist = true;
			break;
		}
	}

	if (!isExist && strWindowName!= "desktop1" && strWindowName != "desktop2")
	{
		MSP_LOG_ERROR << "Can not find,windowName:"<< strWindowName;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_INVALID_FILE_NOT_EXIST;
		return MSP_ERR_INVALID_FILE_NOT_EXIST;
	}
	HWND hwnd = FindWindow(NULL, gbk_windowname.c_str());
	RECT windowRect;
	if (!GetWindowRect(hwnd, &windowRect))
	{
		MSP_LOG_ERROR << "Can not find,windowName:" << strWindowName;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_INVALID_FILE_NOT_EXIST;
		return MSP_ERR_INVALID_FILE_NOT_EXIST;
	}
	MSP_LOG_INFO << "####windowRect left:" << windowRect.left << "right:" << windowRect.right << "top:" << windowRect.top << "bottom:" << windowRect.bottom;
	if (windowRect.left < 0 && windowRect.right < 0 && windowRect.top < 0 && windowRect.bottom < 0)
	{
		MSP_LOG_ERROR << "windowName:" << strWindowName << "is not visible";
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_NO_RESOURCE;
		return MSP_ERR_NO_RESOURCE;
	}

    MSP_LOG_INFO << "StartWindowShare, cid: " << cid << ", windowName: " << strWindowName;

    auto it = videoChannelMap.find(cid);
    if (it == videoChannelMap.end()) {
        MSP_LOG_WARNING << "StartWindowShare, can't find cid: " << cid;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
        return MSP_ERR_RESOURCE_NOT_EXIST;
    }

    if (0 != it->second->SetWindowShareParam(strWindowName)) {
        MSP_LOG_ERROR << "SetWindowShareParam failed";
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_CODE_NULL_PTR;
        return MSP_ERR_CODE_NULL_PTR;
    }
    rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = cid;
    return MSP_SUCCESS;
}

int MspServiceMedia::StopWindowShare(Json::Value& param, Json::Value& rsp)
{
    int64_t resID = param["cid"].asInt();
    auto it = videoChannelMap.find(resID);
    if (it == videoChannelMap.end()) {
        MSP_LOG_WARNING << "StartWindowShare, can't find cid: " << resID;
        rsp["result"] = MSP_ERR_RESOURCE_EXIST;
        return MSP_ERR_RESOURCE_EXIST;
    }

    if (0 != it->second->SetWindowShareParam("")) {
        MSP_LOG_ERROR << "SetWindowShareParam failed";
        rsp["result"] = MSP_FAILED;
        return MSP_FAILED;
    }
    rsp["result"] = MSP_SUCCESS;
    return MSP_SUCCESS;
}

VideoChannelMS2* MspServiceMedia::GetVideoChannelPtr(int cid)
{
	auto videoch = videoChannelMap.find(cid);
	if (videoch == videoChannelMap.end()) {
		return NULL;
	}
	return videoch->second;
}


void createMediaInfoVector(MediaData *data, unsigned char *buffer)
{
	// 0-3 默认初始化为 0 result 4 字节

	// 4-7 为 rsp 4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (655611 >> (8 * i)) & 0xFF;
		buffer[4 + i] = ch;
	}
	// 8-23 format 16 字节
	strcpy((char*)&buffer[8],data->format);

	// 24-27 len 4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->len >> (8 * i)) & 0xFF;
		buffer[24 + i] = ch;
	}

	// 28-31 cid  4 字节
	for (int i = 0; i < 4; i++) {
		unsigned char ch = (data->cid >> (8 * i)) & 0xFF;
		buffer[28 + i] = ch;
	}

	// 32-39 isdn  8 字节
	for (int i = 0; i < 8; i++) {
		unsigned char ch = (data->isdn >> (8 * i)) & 0xFF;
		buffer[32 + i] = ch;
	}

	// 40 之后 len 长度的 二进制流 数据 
	memcpy(&buffer[40], data->data, data->len);
}

/*
typedef struct MediaDataSendBuf{
	unsigned int result; // 4
	unsigned int rsp;   // 4 
	char format[16];    // 16
	unsigned int dataLen; // 4
	unsigned int cid; // 4
	unsigned char* data; //datalen
}MediaDataSendBuf;  size: 
按照这个数据类型去 传输
*/

void MspServiceMedia::noticyAudioMediaDatatoUppe(MediaData *data)
{
	if (data->len <= 0) {
	    MSP_LOG_ERROR << "invalid data, len= " << data->len << ", cid= " << data->cid << ", isdn= " << data->isdn << ", format= " << data->format << ", bitDepth= " << data->id;
		return;
	}
    // 如果data->format 不为PCM流就执行
    if (strcmp(data->format, "PCM") != 0 && strcmp(data->format, "pcm") != 0) {
        noticyMediaDatatoUppe(data);
        return;
    }
	MSP_LOG_DEBUG << "len= " << data->len << ", cid= " << data->cid << ", isdn= " << data->isdn << ", format= " << data->format << ", bitDepth= " << data->id;
	std::vector<int16_t> mediaDataVec;
	int len = 0;
	int16_t value = 0;
	mediaDataVec.clear();
	while (len < data->len) {
		if (len + 1 >= data->len) {
			MSP_LOG_ERROR << "audio data len is invilad.";
			break;
		}
		value = 0;
		value |= data->data[len+1] & 0xFF;
		value = value << 8;
		value |= data->data[len] & 0xFF;
		//char logBuf[512] = "";
		//memset(logBuf,0,sizeof(logBuf));
		//snprintf(logBuf,511,"data[%d]=%02x, data[%d]=%02x, value=%02x", len, data->data[len], len + 1, data->data[len + 1], value);
		//MSP_LOG_INFO << logBuf;
		len += 2;
		mediaDataVec.push_back(value);
	}
	int iChannels = 1;
	std::vector<int16_t> resultHigh = UniversalPCMConverter::convertTo16kMono(
		mediaDataVec, 8000, iChannels, Quality::HIGH);

    // Convert to 16-bit or 32-bit precision based on data->id
    if (data->id == 16) {
        // 16-bit precision: store as int16_t
        int totalLen = resultHigh.size() * sizeof(int16_t);
        unsigned char *mediaDataBuffer = (unsigned char*)calloc(1, totalLen);
        if (nullptr == mediaDataBuffer) {
            MSP_LOG_ERROR << "16-bit calloc failure, size: " << totalLen;
            return;
        }
        
        for (size_t i = 0; i < resultHigh.size(); ++i) {
            int16_t sample = resultHigh[i];
            size_t offset = i * sizeof(int16_t);
            mediaDataBuffer[offset] = static_cast<unsigned char>(sample & 0xFF);
            mediaDataBuffer[offset + 1] = static_cast<unsigned char>((sample >> 8) & 0xFF);
        }
        MediaData pcm16MediaData;
        pcm16MediaData.cid = data->cid;
        pcm16MediaData.id = data->id;
        pcm16MediaData.len = totalLen;
        pcm16MediaData.isdn = data->isdn;
        pcm16MediaData.data = reinterpret_cast<unsigned char*>(mediaDataBuffer);
        strncpy(pcm16MediaData.format, data->format, sizeof(data->format));
    
        unsigned char *buffer = (unsigned char*)calloc(1, pcm16MediaData.len + 40);
        
        if (buffer == nullptr) {
            MSP_LOG_ERROR << "16-bit calloc failure, size: " << (pcm16MediaData.len + 40);
            return;
        }
        createMediaInfoVector(&pcm16MediaData, buffer);    
        boost::mutex::scoped_lock guard(mutexMediaDataDeque);
        m_MediaDataDeque.push_back({ (pcm16MediaData.len + 40), buffer });
    } else if (data->id == 32) {
        // 32-bit precision: store as float (normalized to -1.0 to 1.0)
		std::vector<float> mediaDataFloatVec;
        mediaDataFloatVec.reserve(resultHigh.size());
        for (int16_t sample : resultHigh) {
            mediaDataFloatVec.push_back(sample * (1.0f / 32768.0f));
        }
        int totalLen = mediaDataFloatVec.size() * sizeof(float);
        unsigned char *mediaDataBuffer = (unsigned char*)calloc(1, totalLen);
        if (nullptr == mediaDataBuffer) {
            MSP_LOG_ERROR << "32-bit calloc failure, size: " << totalLen;
            return;
        }
        memcpy(mediaDataBuffer, mediaDataFloatVec.data(), totalLen);

        MediaData pcm32MediaData;
        pcm32MediaData.cid = data->cid;
        pcm32MediaData.id = data->id;
        pcm32MediaData.len = totalLen;
        pcm32MediaData.isdn = data->isdn;
        pcm32MediaData.data = reinterpret_cast<unsigned char*>(mediaDataBuffer);
        strncpy(pcm32MediaData.format, data->format, sizeof(pcm32MediaData.format));

        unsigned char *buffer = (unsigned char*)calloc(1, pcm32MediaData.len + 40);
        if (buffer == nullptr) {
            MSP_LOG_ERROR << "32-bit calloc failure, size: " << (pcm32MediaData.len + 40);
            return;
        }
        createMediaInfoVector(&pcm32MediaData, buffer);
        boost::mutex::scoped_lock guard(mutexMediaDataDeque);
        m_MediaDataDeque.push_back({ (pcm32MediaData.len + 40), buffer });
    } else {
        MSP_LOG_WARNING << "Unsupported bitDepth value: " << data->id << ", expected 16 or 32";
    }
}

void MspServiceMedia::noticyMediaDatatoUppe(MediaData *data)
{
	if (data->len <= 0) {
        MSP_LOG_ERROR << "invalid data, len= " << data->len << ", cid= " << data->cid << ", isdn= " << data->isdn << ", format= " << data->format << ", bitDepth= " << data->id;
		return;
	}
	MSP_LOG_DEBUG << "len= " << data->len << ", cid= " << data->cid << ", isdn= " << data->isdn << ", format= " << data->format << ", bitDepth= " << data->id;
	unsigned char *buffer = (unsigned char*)calloc(1, data->len + 40);
	if (buffer != nullptr) {
		createMediaInfoVector(data, buffer);

		boost::mutex::scoped_lock guard(mutexMediaDataDeque);
		m_MediaDataDeque.push_back({ (data->len + 40), buffer });
	}
}

void MspServiceMedia::asyncSendMediaDataProcess()
{
	MSP_LOG_INFO << "MspServiceMedia::asyncSendMediaDataProcess Start" ;
	while (1) {
		int count = WsManager::getInstance()->getHasSendingMeidaPacketsCount(17803);
		if (count == 0) {
			boost::mutex::scoped_lock guard(mutexMediaDataDeque);
			if (!m_MediaDataDeque.empty()) {
				auto jsonMsg = m_MediaDataDeque.front();
				WsManager::getInstance()->asyncSend(17803, jsonMsg.first, jsonMsg.second);
			}
		}
		Sleep(10);
		if (!asyncSendIsRuning) {
			{
				clearMediaDataDeque();
			}
			MSP_LOG_INFO << "MspServiceMedia::asyncSendMediaDataProcess End";
			break;
		}
	}
}

void MspServiceMedia::popMediaDataDequeFront()
{
	boost::mutex::scoped_lock guard(mutexMediaDataDeque);
	if (!m_MediaDataDeque.empty()) {
		auto& frontElement = m_MediaDataDeque.front();

		// 释放 uint8_t* 指向的内存
		if (frontElement.second != nullptr) {
			free(frontElement.second);  // 释放动态分配的内存
			frontElement.second = nullptr; // 避免悬挂指针
		}

		// 移除队列中的第一个元素
		m_MediaDataDeque.pop_front();
	}
}

void MspServiceMedia::clearMediaDataDeque()
{
	boost::mutex::scoped_lock guard(mutexMediaDataDeque);
	for (auto& item : m_MediaDataDeque) {
		free(item.second);  // 释放 uint8_t* 指向的内存
	}
	m_MediaDataDeque.clear();
}


int MspServiceMedia::SetMediaMode(Json::Value& param, Json::Value& rsp)
{
	if (!param.isMember("cid") || !param.isMember("type") || !param.isMember("switch")) {
		return MSP_ERR_INVALID_PARAM;
	}
    int64_t resID = 0;
    int64_t type = 0;
    int64_t switch_int = 0;
    int64_t bitDepth = 16;
    int direction = 0;

    if (param["cid"].empty()) {
        MSP_LOG_ERROR << "cid is empty.";
        return MSP_ERR_INVALID_PARAM;
    }
    resID = param["cid"].asInt();

    if (param["type"].empty()) {
        MSP_LOG_ERROR << "type is empty.";
        return MSP_ERR_INVALID_PARAM;
    }
    type = param["type"].asInt();

    if (param["switch"].empty()) {
        MSP_LOG_ERROR << "switch is empty.";
        return MSP_ERR_INVALID_PARAM;
    }
    switch_int = param["switch"].asInt();
    if (switch_int < 0 || switch_int > 1) {
        rsp["result"] = MSP_DEFAULT_ERROR;
        MSP_LOG_ERROR << "switch is invalid, value: " << switch_int;
        return MSP_ERR_INVALID_PARAM;
    }

    if (param["bitDepth"].empty()) {
        MSP_LOG_ERROR << "bitDepth is empty.";
        return MSP_ERR_INVALID_PARAM;
    }
    bitDepth = param["bitDepth"].asInt();
    bitDepth = bitDepth == 32 ? 32 : 16;

	MediaDataParam dataParam = {0};
	dataParam.cid = resID;
	dataParam.id = bitDepth;
	dataParam.media_data_switch = switch_int;
	dataParam.dataType = 0;
	dataParam.directory = 1;
    if (param.isMember("caller")) {
        dataParam.caller = param["caller"].asInt64();
		g_caller = dataParam.caller;
    }
    if (param.isMember("callee")) {
        dataParam.callee = param["callee"].asInt64();
    }

    if (param.isMember("direction")) {
        if (param["direction"].isInt()) {
            direction = param["direction"].asInt();
        } else {
            MSP_LOG_ERROR << "Invalid direction param: " << param["direction"].toStyledString();
            return MSP_ERR_INVALID_PARAM;
        }
    }

    if (param.isMember("call_direction")) {
        dataParam.directory = param["call_direction"].asInt();
    }

    if (param.isMember("destAudio")) {
        dataParam.dataType = param["destAudio"].asInt();
    } 
	MSP_LOG_INFO << "[SetMediaMode] query param cid: " << resID << ", switch: " << switch_int << ", type: " << type 
		<< ", caller: " << dataParam.caller << ", callee: " << dataParam.callee << ", direction: " << direction 
        << ", bitDepth: " << bitDepth << ", call_direction: " << dataParam.directory << ", destAudio: " << dataParam.dataType;
    switch (type) {
        case 0: { // 透传音频数据
            auto iter = voiceChannelMap.find(resID);
            if (iter == voiceChannelMap.end()) {
                MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
                rsp["result"] = MSP_DEFAULT_ERROR;
                return MSP_ERR_RESOURCE_NOT_EXIST;
            }
            iter->second->audioChannel->setMediaDataSwitch(dataParam, direction);
            break;
        }
		case 1: { // 透传视频数据
			auto it = videoChannelMap.find(resID);
			if (it == videoChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}
			it->second->setMediaDataSwitch(dataParam);
			break;
		}
        case 2: { // 透传音频、视频数据
			auto it = videoChannelMap.find(resID);
			if (it == videoChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}
			
			auto iter = voiceChannelMap.find(resID);
			if (iter == voiceChannelMap.end()) {
				MSP_LOG_WARNING << "SetMediaMode, can't find cid: " << resID;
				rsp["result"] = MSP_DEFAULT_ERROR;
				return MSP_ERR_RESOURCE_NOT_EXIST;
			}
			it->second->setMediaDataSwitch(dataParam);
			iter->second->audioChannel->setMediaDataSwitch(dataParam, direction);  
            break;
        }
        default:{
            rsp["result"] = MSP_DEFAULT_ERROR;
			return MSP_ERR_INVALID_PARAM;
        }
    }
    
	if (!asyncSendIsRuning) {
		boost::thread wsThread(MspServiceMedia::asyncSendMediaDataProcess);
		wsThread.detach();
		asyncSendIsRuning = true;
	}

    rsp["result"] = MSP_SUCCESS;
    rsp["cid"] = resID;
    rsp["switch"] = switch_int;
	rsp["type"] = type;
    return MSP_SUCCESS;
}

int MspServiceMedia::QueryVideoInfo(Json::Value& param, Json::Value& rsp)
{
	std::string fmt;
	int VideoLossRate;
	int FrameRate;
	int VideoBitrate;

	int64_t cid = param["cid"].asInt();
	MSP_LOG_INFO << "QueryVideoInfo, cid " << cid;
	auto it = videoChannelMap.find(cid);
	if (it == videoChannelMap.end()) {
		MSP_LOG_WARNING << "QueryVideoInfo, can't find cid: " << cid;
		rsp["cid"] = cid;
		rsp["result"] = MSP_ERR_RESOURCE_NOT_EXIST;
		return MSP_ERR_RESOURCE_NOT_EXIST;
	}
	auto ch = it->second;

	fmt = ch->GetVideoFmt();
	VideoLossRate = ch->GetVideoLossrate();
	FrameRate = ch->GetVideoFramerate();
	VideoBitrate = ch->GetVideoBitrate();
	VideoBitrate = VideoBitrate / 1000;// kbps

	float fVideoLossRate = VideoLossRate;
	fVideoLossRate /= 100;
	std::stringstream ss;
	ss << std::fixed << std::setprecision(2) << fVideoLossRate;

	rsp["fmt"] = fmt;
	rsp["VideoLossRate"] = ss.str();
	rsp["FrameRate"] = FrameRate;
	rsp["VideoBitrate"] = VideoBitrate;
	rsp["result"] = MSP_SUCCESS;
	rsp["cid"] = cid;
	return MSP_SUCCESS;
}

int MspServiceMedia::WavTransferPcm(Json::Value& param, Json::Value& rsp)
{
	MSP_LOG_INFO << "WavTransferPcm entry.";
	bool bBigFlag = false;
	bool bSwitch = true;
	if (param.isMember("switch")) {
		bSwitch = param["switch"].asBool();
	}
	MSP_LOG_INFO << "WavTransferPcm, switch:" << bSwitch;
	if (!bSwitch) {
		asyncSendIsRuning = false;
		return MSP_ERR_INVALID_PARAM;
	}
	if (param.isMember("Big")) {
		bBigFlag = param["Big"].asBool();
	}
	std::string strFileDir = param["fileDir"].asString();
	MSP_LOG_INFO << "WavTransferPcm fileDir: " << strFileDir;
	WAVToPCMConverter converter;
	MediaData mediaData = {0};

	if (!asyncSendIsRuning) {
		boost::thread wsThread(MspServiceMedia::asyncSendMediaDataProcess);
		wsThread.detach();
		asyncSendIsRuning = true;
	}
	// 转换WAV文件
	if (converter.readWAVFile(strFileDir.c_str())) {
		converter.printAudioInfo();
		//// 保存原始PCM数据
		//converter.savePCMToFile("output.pcm");
		// 获取PCM数据进行处理
		const auto& pcmData = converter.getPCMData();
		mediaData.cid = 1111;
		mediaData.id = 1111;
		mediaData.isdn = 1008611;
		snprintf(mediaData.format, 16, "%s", "PCM");

		//std::vector<int16_t> resultHigh = HighQualityPCMConverter::convertHighQuality(pcmData);
		std::vector<int16_t> resultHigh = UniversalPCMConverter::convertTo16kMono(
			pcmData, converter.getBitsPerSample(), converter.getChannels(), Quality::HIGH);
		int totalLen = resultHigh.size() * sizeof(int16_t);
		unsigned char *mediaDataBuffer = (unsigned char*)calloc(1, totalLen);

		for (size_t i = 0; i < resultHigh.size(); ++i) {
			int16_t sample = resultHigh[i];
			size_t offset = i * sizeof(int16_t);

			if (!bBigFlag) {
				// 小端序：低字节在前
				mediaDataBuffer[offset] = static_cast<unsigned char>(sample & 0xFF);
				mediaDataBuffer[offset + 1] = static_cast<unsigned char>((sample >> 8) & 0xFF);
			}
			else {
				// 大端序：高字节在前
				mediaDataBuffer[offset] = static_cast<unsigned char>((sample >> 8) & 0xFF);
				mediaDataBuffer[offset + 1] = static_cast<unsigned char>(sample & 0xFF);
			}
		}

		MSP_LOG_INFO << "start noticyMediaDatatoUppe data.";
		int tempLen = 0;
		while (tempLen < totalLen && (tempLen + 256 < totalLen)) {
			mediaData.data = reinterpret_cast<unsigned char*>(mediaDataBuffer + tempLen);
			mediaData.len = 256;
			MspServiceMedia::noticyMediaDatatoUppe(&mediaData);
			tempLen += 256;
		}
		if (tempLen != totalLen) {
			mediaData.data = reinterpret_cast<unsigned char*>(mediaDataBuffer + tempLen);
			mediaData.len = totalLen - tempLen;
			MspServiceMedia::noticyMediaDatatoUppe(&mediaData);
		}

		MSP_LOG_INFO << "WavTransferPcm leave";
	}

	rsp["result"] = MSP_SUCCESS;
	return MSP_SUCCESS;
}