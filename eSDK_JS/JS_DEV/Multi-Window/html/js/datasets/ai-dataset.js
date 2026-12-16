var ai = {
    interfaces: {
        getAbstract: {
            header: "cloudICP.dispatch.ai.getAbstract(param)",
            params: {
                "State": "Start",      // 语音识别唯一标识
                "Content": "待提炼摘要的字符串", // 待获取摘要的字符串
                "ConversationId":"",
                "TaskID":"可选参数，State=Stop时必填，填入任务ID", // 可选参数，State=Stop时必填，填入任务ID
                callback: "function() {printLog(data);}" // 结果回调
            }
        },
        audio2text: {
            header: "cloudICP.dispatch.ai.audio2text(param)",
            params: {
                "fileUrl": "能获取音频文件的URL，与file二选一",       // 能获取音频文件的URL
                "file": "音频文件的二进制内容，与fileUrl二选一",      // 文件格式支持：'amr','mp3','mp4','aac', 'wma', 'm4a', 'wav', 'webm','pcm'
                "targetLanguage":"en/zh-CN/ar",       // en：英语  zh-CN：中文 ar：阿拉伯语  默认中文
                callback: "function() {printLog(data);}" // 结果回调
            }
        },
        chat: {
            header: "cloudICP.dispatch.ai.chat(param)",
            params: {
                "State": "Start",      // 交互式应答唯一标识
                "Content": "问答的内容", // 问答的内容
                "ConversationId":"",    // 一个问答内容需要追加时，提供问答的任务ID
                "TaskID":"可选参数，State=Stop时必填，填入任务ID", // 可选参数，State=Stop时必填，填入任务ID
                callback: "function() {printLog(data);}" // 结果回调
            }
        },
        translate: {
            header: "cloudICP.dispatch.ai.translate(param)",
            params: {
                "text": "待翻译文本，UTF-8 编码",       // 待翻译文本
                "source_lang": "zh/en-US/ar",           // 源语言，默认 zh
                "target_lang": "zh/en-US/ar",           // 目标语言，默认 en-US
                callback: "function() {printLog(data);}" // 结果回调
            }
        },
        conf2text: {
            header: "cloudICP.dispatch.ai.conf2text(param)",
            params: {
                "fileUrl": "语音文件 URL",              // 语音文件 URL
                "type": "audio/video",                  // 文件类型，默认 audio
                callback: "function() {printLog(data);}" // 结果回调
            }
        }
    }
}