#include <ppapi/gl/GLES2/gl2.h>
#include <ppapi/gl/GLES2/gl2ext.h>
#include <memory>
#include "ppapi/c/pp_errors.h"
#include "ppapi/cpp/graphics_3d.h"
#include "ppapi/cpp/graphics_3d_client.h"
#include "ppapi/cpp/graphics_2d.h"
#include "ppapi/cpp/instance.h"
#include "ppapi/cpp/module.h"
#include "ppapi/cpp/var.h"
#include "ppapi/cpp/var_dictionary.h"
#include "ppapi/gl/gl2ext_ppapi.h"
#include "ppapi/utility/completion_callback_factory.h"
#include "ppapi/utility/threading/simple_thread.h"
#include "ppapi/utility/threading/lock.h"
#include "ppapi/cpp/media_stream_video_track.h"
#include "ppapi/cpp/video_frame.h"
#include "sharememory/SharedMemory.h"
#include "sharememory/eLTE_Error.h"

#define AssertNoGLError() \
  PP_DCHECK(!glGetError());

const int MAX_NUM = 1000000000;

typedef struct PPAPI_Rect
{
    int x, y;
    int w, h;
} PPAPI_Rect;

namespace {

    class RenderModule : public pp::Module {
    public:
        RenderModule() : pp::Module() {}
        virtual ~RenderModule() {}
        virtual pp::Instance* CreateInstance(PP_Instance instance);
    };

    class VideoRender : public pp::Instance, public pp::Graphics3DClient {
    public:
        VideoRender(PP_Instance instance, pp::Module* module);
        virtual ~VideoRender();
        virtual void DidChangeView(const pp::Rect& position, const pp::Rect& clip_ignored);
        virtual void HandleMessage(const pp::Var& message_data);
        virtual void Graphics3DContextLost() {
            LogToConsole(PP_LOGLEVEL_LOG, pp::Var("Graphics3DContextLost +++++++++++"));
            InitGL();
            CreateTextures();
            Render();
        };

        std::string getStreamId() {
            return userId;
        }
    private:
        void Render();
        void InitGL();
        void CreateTextures();
        GLuint CreateTexture(int32_t w, int32_t h, int unit, bool rgb);
        void CreateGLObjects();
        void CreateShader(GLuint program, GLenum type, const char* source);
        void onDoneRender(int32_t result);
        void StartThread(int32_t result);
        void Paint(uint8_t* data, uint32_t w, uint32_t h);
        void FreeGLBuffer();
        void DrawYUV();

        void VideoDisplay(int32_t result);

        void AdjustOutRect(PPAPI_Rect &srcRect, PPAPI_Rect &dstRect, PPAPI_Rect &outRect);
        void setDisplayRect(uint32_t w, uint32_t h);

        void FreeYUVFrame(YuvFrame* frame);

        void startPlay();
        void closePlay();
        void ClearDisplay();

		void printfRect(char* flagStr, PPAPI_Rect& rect);

    private:
        bool _bRendering;
        bool _needRender;
        bool closeFlag;
        bool NeedClear;
        pp::Size pluginSize;
        GLuint	_programYuv;
        GLuint program_rgb_;
        GLuint texture_rgb_;
        GLuint	_yTexture, _uTexture, _vTexture;
        pp::CompletionCallbackFactory<VideoRender> _callback;

        uint32_t			_width, _height;

        pp::SimpleThread*	_thread;
        pp::Lock			_lock;
        pp::Graphics3D*	_context;
        std::string			userId;

        bool inited;

        SharedMemory *pShareMemory;
        bool isStart;
		int recvFrameNum;
    };

    void log_print(void* handle, char* str)
    {
        VideoRender* pVideoReader = (VideoRender*)handle;
        pVideoReader->LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(pVideoReader->getStreamId()), pp::Var(str));
    }

    VideoRender::VideoRender(PP_Instance instance, pp::Module* module)
        : pp::Instance(instance), pp::Graphics3DClient(this), _bRendering(false), _needRender(false),
        _yTexture(0), _uTexture(0), _vTexture(0), _width(0), _height(0),
        _callback(this), closeFlag(true), _thread(NULL), _context(NULL),
        inited(false),
        pShareMemory(NULL),
        isStart(false), 
        userId(""),
        NeedClear(false),
		recvFrameNum(0)
     {

        LogToConsole(PP_LOGLEVEL_LOG, pp::Var(instance));
		LogToConsole(PP_LOGLEVEL_LOG, pp::Var("VideoRender::VideoRender"));

        if (!glInitializePPAPI(pp::Module::Get()->get_browser_interface())) {
            LogToConsole(PP_LOGLEVEL_ERROR, pp::Var("Unable to init GL PPAPI!"));
            assert(false);
        }
		LogToConsole(PP_LOGLEVEL_LOG, pp::Var("VideoRender::VideoRender end"));
    }

    VideoRender::~VideoRender() 
    {
        _lock.Acquire();
        closeFlag = true;

        if (NULL != _thread) {
            delete _thread;
            _thread = NULL;
        }

        _lock.Release();

        if (!userId.empty()) {
            char mesStr[64] = { 0 };
            sprintf_s(mesStr, "%s closed", userId.c_str());
            LogToConsole(PP_LOGLEVEL_LOG, pp::Var(mesStr));
        }
        userId = "";

        FreeGLBuffer();
        if (NULL != _context) {
            delete _context;
            _context = NULL;
        }
    }

    void VideoRender::DidChangeView(const pp::Rect& position, const pp::Rect& clip_ignored) 
    {

        if (position.width() == 0 || position.height() == 0 || position.size() == pluginSize) {
            return;
        }

		LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("DidChangeView message!++++++++++++"));
        pluginSize = position.size();

		if (pShareMemory) {
			pShareMemory->SetWindowsSize(pluginSize.width(), pluginSize.height());
		}

        if (inited == false) {
            inited = true;
            InitGL();
            Render();
        } else {
            _context->ResizeBuffers(pluginSize.width(), pluginSize.height());
        }
    }

    void VideoRender::startPlay()
    {
        if (!userId.empty()) {
            if (pShareMemory == NULL) {
                pShareMemory = new SharedMemory(userId);
                pShareMemory->SetLogfunc(log_print);
                pShareMemory->setHandle((void*)this);
            }
            else {
                pShareMemory->ResetUserid(userId);
				pShareMemory->ClearYuvFrames();
            }
			pShareMemory->StartReadData();
        }

        closeFlag = false;
        if (NULL == _thread) {
            _thread = new pp::SimpleThread(this);
            _thread->Start();
            _thread->message_loop().PostWork(_callback.NewCallback(&VideoRender::StartThread));
        }
    }

    void VideoRender::ClearDisplay()
    {
        glSetCurrentContextPPAPI(_context->pp_resource());

        glClearColor(0.2f, 0.2f, 0.2f, 0);
        glClear(GL_COLOR_BUFFER_BIT);

        pp::CompletionCallback cb = _callback.NewCallback(
            &VideoRender::onDoneRender);

        _context->SwapBuffers(cb);

        LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("ClearDisplay"));
    }

    void VideoRender::closePlay()
    {

		if (closeFlag) {
			return;
		}

        closeFlag = true;
        
        if (_thread) {
            _thread->Join();
            delete _thread;
            _thread = NULL;
        }

        Sleep(200);
        ClearDisplay();
        NeedClear = true;

		pShareMemory->StopReadData();
       

        if (pShareMemory) {
            pShareMemory->StopRevMsg();
            delete pShareMemory;
            pShareMemory = NULL;
        }
    }

    void VideoRender::HandleMessage(const pp::Var&   msg) 
    {
        if (!msg.is_dictionary()) {
            LogToConsole(PP_LOGLEVEL_ERROR, pp::Var("Invalid message!"));
            return;
        }

        pp::VarDictionary msgDict(msg);
        std::string command = msgDict.Get("command").AsString();
        if (command == "play") {
            _width = _height = 0;
            userId = msgDict.Get("isdn").AsString();
            LogToConsole(PP_LOGLEVEL_LOG, pp::Var(userId.c_str()));
            startPlay();
            
        } else if (command == "close") {
            closePlay();
        } 
    }

    void VideoRender::StartThread(int32_t result)
    {
        while (!closeFlag) {

            // 开打共享内存
            if (eLTE_SDK_ERR_SUCCESS != pShareMemory->InitResource()) {
                LogToConsole(PP_LOGLEVEL_LOG, pp::Var("InitResource fail!"));
                Sleep(20);
                continue;
            }

            LogToConsole(PP_LOGLEVEL_LOG, pp::Var("InitResource success!"));

            // 启动读共享内存线程
            if (eLTE_SDK_ERR_SUCCESS == pShareMemory->StartRevMsg()) {

                LogToConsole(PP_LOGLEVEL_LOG, pp::Var("StartRevMsg success!"));
				pShareMemory->SetWindowsSize(pluginSize.width(), pluginSize.height());
                // 启动渲染线程
                pp::Module::Get()->core()->CallOnMainThread(0, _callback.NewCallback(&VideoRender::VideoDisplay));

                break;
            }
            LogToConsole(PP_LOGLEVEL_LOG, pp::Var("StartRevMsg fail!"));

            Sleep(20);
        }
    }

    void VideoRender::FreeYUVFrame(YuvFrame* frame)
    {
        if (frame) {
            delete[] frame->planes[0];
            delete frame;
            frame = NULL;
        }
    }

	void VideoRender::VideoDisplay(int32_t result)
	{
		if (recvFrameNum % 1000 == 0) {
			LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("VideoDisplay enter+++++++++++++++++++"));
		}

        YuvFrame* yuvFrame = NULL;

        if (!closeFlag && inited) {
            yuvFrame = pShareMemory->PopYuvFrame();
        }

        if (yuvFrame) {
            if (yuvFrame->w > 0 && yuvFrame->h > 0) {
                Paint(yuvFrame->planes[0], yuvFrame->w, yuvFrame->h);
            }
        }

        FreeYUVFrame(yuvFrame);

        if (closeFlag) {
            LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("exist display"));
            return;
        }

		recvFrameNum = ((recvFrameNum + 1) % MAX_NUM);

        pp::Module::Get()->core()->CallOnMainThread(5, _callback.NewCallback(&VideoRender::VideoDisplay));
    }

    void VideoRender::AdjustOutRect(PPAPI_Rect &srcRect, PPAPI_Rect &dstRect, PPAPI_Rect &outRect)
    {
        if (srcRect.w == 0 || srcRect.h == 0)
        {
            return;
        }
        double xr = (double)dstRect.w / (double)srcRect.w;
        double yr = (double)dstRect.h / (double)srcRect.h;
        if (xr > yr)
        {
            outRect.x = int(abs(dstRect.w - srcRect.w*yr) / 2);
            outRect.y = 0;
            outRect.w = int(srcRect.w*yr);
            outRect.h = dstRect.h;
        }
        else
        {
            outRect.x = 0;
            outRect.y = int(abs(dstRect.h - srcRect.h*xr) / 2);
            outRect.w = dstRect.w;
            outRect.h = int(srcRect.h*xr);
        }
		outRect.w = (outRect.w / 16) * 16;
		outRect.h = (outRect.h / 16) * 16;
    }

	void VideoRender::printfRect(char* flagStr, PPAPI_Rect& rect)
	{
		char buf[200] = { 0 };
		sprintf_s(buf, "%s x %d y %d width %d height %d", flagStr, rect.x, rect.y, rect.w, rect.h);

		LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var(buf));
	}

    void VideoRender::setDisplayRect(uint32_t w, uint32_t h)
    {
        PPAPI_Rect srsRect;
        srsRect.x = 0;
        srsRect.y = 0;
        srsRect.w = w;
        srsRect.h = h;

        PPAPI_Rect dstRect;
        dstRect.x = 0;
        dstRect.y = 0;
        dstRect.w = pluginSize.width();
        dstRect.h = pluginSize.height();

        PPAPI_Rect outRect = { 0, 0, 0, 0 };

        AdjustOutRect(srsRect, dstRect, outRect);
        glViewport(outRect.x, outRect.y, outRect.w, outRect.h);
    }


    void VideoRender::Paint(uint8_t* data, uint32_t width, uint32_t hight)
    {
		if (recvFrameNum % 100 == 0) {
			LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var((int)width));
			LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var((int)hight));
		}
        
        if (width != _width || hight != _height) {
            _width = width;
            _height = hight;
            glSetCurrentContextPPAPI(_context->pp_resource());
            CreateTextures();
        }

        glSetCurrentContextPPAPI(_context->pp_resource());


        setDisplayRect(width, hight);

        int yuvYLen = width * hight;
        glActiveTexture(GL_TEXTURE0);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, width, hight, GL_LUMINANCE, GL_UNSIGNED_BYTE, data);
        data += yuvYLen;

        int yuvUVWidth = width / 2;
        int yuvUVHight = hight / 2;
        int yuvUVLen = yuvUVWidth * yuvUVHight;
        glActiveTexture(GL_TEXTURE1);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, yuvUVWidth, yuvUVHight, GL_LUMINANCE, GL_UNSIGNED_BYTE, data);
        data += yuvUVLen;

        glActiveTexture(GL_TEXTURE2);
        glTexSubImage2D(GL_TEXTURE_2D, 0, 0, 0, yuvUVWidth, yuvUVHight, GL_LUMINANCE, GL_UNSIGNED_BYTE, data);

        if (_bRendering) {
            _needRender = true;
        }
        else {
            Render();
        }
    }


    void VideoRender::Render() 
    {
        _bRendering = true;
        _needRender = false;

        glSetCurrentContextPPAPI(_context->pp_resource());
        if (_yTexture) {

            DrawYUV();
        }
        else {
            glClear(GL_COLOR_BUFFER_BIT);
        }

        pp::CompletionCallback cb = _callback.NewCallback(
            &VideoRender::onDoneRender);

        _context->SwapBuffers(cb);
    }

    void VideoRender::onDoneRender(int32_t result) 
    {
        _bRendering = false;

        if (_needRender) {
            LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("onDoneRender++++++++++++++++++++++++"));
            //Render();
            _needRender = false;
        }

        if (NeedClear) {
            LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("onDoneRender++++++++++ClearDisplay++++++++++++++"));
            NeedClear = false;
            ClearDisplay();
        }
    }

    void VideoRender::InitGL() 
    {
        PP_DCHECK(pluginSize.width() && pluginSize.height());
        _bRendering = false;

        if (_context) {
            delete _context;
        }

        int32_t attributes[] = {
            PP_GRAPHICS3DATTRIB_ALPHA_SIZE, 0,
            PP_GRAPHICS3DATTRIB_BLUE_SIZE, 8,
            PP_GRAPHICS3DATTRIB_GREEN_SIZE, 8,
            PP_GRAPHICS3DATTRIB_RED_SIZE, 8,
            PP_GRAPHICS3DATTRIB_DEPTH_SIZE, 0,
            PP_GRAPHICS3DATTRIB_STENCIL_SIZE, 0,
            PP_GRAPHICS3DATTRIB_SAMPLES, 0,
            PP_GRAPHICS3DATTRIB_SAMPLE_BUFFERS, 0,
            PP_GRAPHICS3DATTRIB_WIDTH, pluginSize.width(),
            PP_GRAPHICS3DATTRIB_HEIGHT, pluginSize.height(),
            PP_GRAPHICS3DATTRIB_NONE,
        };

		LogToConsoleWithSource(PP_LOGLEVEL_LOG, pp::Var(userId), pp::Var("++++++++++InitGL++++++++++++++"));
        _context = new pp::Graphics3D(this, attributes);
        PP_DCHECK(!_context->is_null());

        glSetCurrentContextPPAPI(_context->pp_resource());

        // Set viewport window size and clear color bit.
        glClearColor(0.2f, 0.2f, 0.2f, 1);
        glClear(GL_COLOR_BUFFER_BIT);
        glViewport(0, 0, pluginSize.width(), pluginSize.height());

        BindGraphics(*_context);
        AssertNoGLError();

        CreateGLObjects();
    }

    void VideoRender::DrawYUV() 
    {
        static const float kColorMatrix[9] = {
            1.1643828125f, 1.1643828125f, 1.1643828125f,
            0.0f, -0.39176171875f, 2.017234375f,
            1.59602734375f, -0.81296875f, 0.0f
        };

		glClear(GL_COLOR_BUFFER_BIT);

        glUseProgram(_programYuv);
        glUniform1i(glGetUniformLocation(_programYuv, "y_texture"), 0);
        glUniform1i(glGetUniformLocation(_programYuv, "u_texture"), 1);
        glUniform1i(glGetUniformLocation(_programYuv, "v_texture"), 2);
        glUniformMatrix3fv(glGetUniformLocation(_programYuv, "color_matrix"),
            1, GL_FALSE, kColorMatrix);
        AssertNoGLError();

        GLint pos_location = glGetAttribLocation(_programYuv, "a_position");
        GLint tc_location = glGetAttribLocation(_programYuv, "a_texCoord");
        AssertNoGLError();
        glEnableVertexAttribArray(pos_location);
        glVertexAttribPointer(pos_location, 2, GL_FLOAT, GL_FALSE, 0, 0);
        glEnableVertexAttribArray(tc_location);
        glVertexAttribPointer(
            tc_location, 2, GL_FLOAT, GL_FALSE, 0,
            reinterpret_cast<void*>(8 *
                sizeof(GLfloat)));  // Skip position coordinates.
        AssertNoGLError();

        glDrawArrays(GL_TRIANGLE_STRIP, 0, 4);
        AssertNoGLError();
    }

    void VideoRender::CreateGLObjects()
    {
        // Code and constants for shader.
        static const char kVertexShader[] =
            "varying vec2 v_texCoord;            \n"
            "attribute vec4 a_position;          \n"
            "attribute vec2 a_texCoord;          \n"
            "void main()                         \n"
            "{                                   \n"
            "    v_texCoord = a_texCoord;        \n"
            "    gl_Position = a_position;       \n"
            "}";

        static const char kFragmentShaderYUV[] =
            "precision mediump float;                                   \n"
            "varying vec2 v_texCoord;                                   \n"
            "uniform sampler2D y_texture;                               \n"
            "uniform sampler2D u_texture;                               \n"
            "uniform sampler2D v_texture;                               \n"
            "uniform mat3 color_matrix;                                 \n"
            "void main()                                                \n"
            "{                                                          \n"
            "  vec3 yuv;                                                \n"
            "  yuv.x = texture2D(y_texture, v_texCoord).r;              \n"
            "  yuv.y = texture2D(u_texture, v_texCoord).r;              \n"
            "  yuv.z = texture2D(v_texture, v_texCoord).r;              \n"
            "  vec3 rgb = color_matrix * (yuv - vec3(0.0625, 0.5, 0.5));\n"
            "  gl_FragColor = vec4(rgb, 1.0);                           \n"
            "}";

        // Create shader programs.
        _programYuv = glCreateProgram();
        CreateShader(_programYuv, GL_VERTEX_SHADER, kVertexShader);
        CreateShader(_programYuv, GL_FRAGMENT_SHADER, kFragmentShaderYUV);
        glLinkProgram(_programYuv);
        AssertNoGLError();

        static const float kVertices[] = { -1, 1, -1, -1, 1, 1, 1, -1, 0, 0, 0, 1, 1, 0, 1, 1, };
        GLuint buffer;
        glGenBuffers(1, &buffer);
        glBindBuffer(GL_ARRAY_BUFFER, buffer);
        glBufferData(GL_ARRAY_BUFFER, sizeof(kVertices), kVertices, GL_STATIC_DRAW);
        AssertNoGLError();
    }


    void VideoRender::CreateShader(
        GLuint program, GLenum type, const char* source) 
    {
        GLuint shader = glCreateShader(type);
        GLint length = static_cast<GLint>(strlen(source) + 1);
        glShaderSource(shader, 1, &source, &length);
        glCompileShader(shader);
        glAttachShader(program, shader);
        glDeleteShader(shader);
    }

    void VideoRender::CreateTextures() 
    {
        int32_t width = _width;
        int32_t height = _height;
        if (width == 0 || height == 0)
            return;
        if (_yTexture)
            glDeleteTextures(1, &_yTexture);
        if (_uTexture)
            glDeleteTextures(1, &_uTexture);
        if (_vTexture)
            glDeleteTextures(1, &_vTexture);

        _yTexture = CreateTexture(width, height, 0, false);
        _uTexture = CreateTexture(width / 2, height / 2, 1, false);
        _vTexture = CreateTexture(width / 2, height / 2, 2, false);

    }

    GLuint VideoRender::CreateTexture(int32_t width, int32_t height, int unit, bool rgba) 
    {

        GLuint texture_id;
        glGenTextures(1, &texture_id);
        AssertNoGLError();

        // Assign parameters.
        glActiveTexture(GL_TEXTURE0 + unit);
        glBindTexture(GL_TEXTURE_2D, texture_id);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_NEAREST);
        glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_NEAREST);
        glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        glTexParameterf(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        // Allocate texture.
        glTexImage2D(GL_TEXTURE_2D, 0,
            rgba ? GL_BGRA_EXT : GL_LUMINANCE,
            width, height, 0,
            rgba ? GL_BGRA_EXT : GL_LUMINANCE, GL_UNSIGNED_BYTE, NULL);
        AssertNoGLError();
        return texture_id;
    }

    void VideoRender::FreeGLBuffer() 
    {
		glSetCurrentContextPPAPI(_context->pp_resource());

        if (_yTexture)
            glDeleteTextures(1, &_yTexture);
        if (_uTexture)
            glDeleteTextures(1, &_uTexture);
        if (_vTexture)
            glDeleteTextures(1, &_vTexture);
        glClearColor(0.2f, 0.2f, 0.2f, 1);
        glClear(GL_COLOR_BUFFER_BIT);
        glDeleteProgram(_programYuv);
    }

    pp::Instance* RenderModule::CreateInstance(PP_Instance instance) 
    {

        return new VideoRender(instance, this);
    }
}

namespace pp 
{
    Module* CreateModule() 
    {
        return new RenderModule();
    }
}
