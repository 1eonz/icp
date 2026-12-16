# JS_UMP_SDK
通讯能力集成，使用参考ump-demo/html/index.html文件


## UMPSDK实例初始化
### UMPSDK
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| mdcip | mdcip | string | 是 | 无 | 无 |
| isdn | 通讯账号 | string | 是 | 无 | 无 |
| isdnPassword | 通讯账号密码 | string | 是 | 无 | 无 |
| url | 用作跨域代理的url统一前缀地址，只是一个前缀，不带ip和端口，可参考demo中的nginx.conf文件中的代理配置 | string | 否 | 无 | 无 |
| style | 来电卡片的自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |
| callback | 用于判断实例化是否完成的回调函数，当返回对象的rsp为'0'时，初始化实例成功 | function | 否 | 无 | 无 |

## UMPSDK实例对象的方法（假定实例名为ump）
### ump.voice.dial
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| target | 对端isdn号 | string | 是 | 无 | 无 |
| style | 语音通话卡片自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |

### ump.video.dial
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| target | 对端isdn号 | string | 是 | 无 | 无 |
| style | 视频点呼卡片自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |

### ump.monitor.dial
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| target | 对端isdn号 | string | 是 | 无 | 无 |
| fmt | 监控摄像头分辨率 | string | 否 | 4K，2K，1080P，720P， D1， CIF， QCIF | 4K |
| mute | 是否需要伴音（该参数只对终端有效），0：带伴音， 1：不带伴音 | string | 否 | 0，1 | 0 |
| confirm | 接听方式（该参数只对终端有效），0：自动接听， 1：手动接听 | string | 否 | 0，1 | 0 |
| camera | 摄像头选择（该参数只对终端有效），0：前置， 1：后置， 2：外置摄像头 | string | 否 | 0，1，2 | 0 |
| style | 摄像头卡片自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |

### ump.group.open
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| groupId | 群组isdn | string | 是 | 无 | 无 |
| style | 群组卡片自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |

### ump.msg.send
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| target | 对端isdn组成的数组 | string[] | 是 | 无 | 无 |
| content | 短信内容 | string | 是 | 无 | 无 |
| attchement | 附件file对象，发送彩信时使用 | File | 否 | 无 | 无 |

### ump.metting.dial
| 参数 | 说明 | 类型 | 是否必填 | 可选值 | 默认值 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| type | 会议类型 | string[] | 是 | immediately（即时）、appoint（预约） | 无 |
| param | 创会参数（参考SDK接口文档） | object | 是 | 无 | 无 |
| style | 会议窗口卡片自定义样式（如果需要自定义样式，更推荐找到类名进行样式覆盖） | string | 否 | 无 | 无 |

#### ump-demo的演示使用
 1. ### 通过nginx加载demo页面。 （注意事项：项目路径不能带中文，否则nginx启动不成功）
	1.1 解压logs-temp.zip到文件所在路径下
	1.2 如果功能页面在二开服务器上可通过：在ump-demo/conf/nginx.conf文件中修改49行中的网络地址，改成自己ump前台页面地址（ip:端口）
	    如果功能页面是本地demo页面，测试忽略当前操作。
	1.3 打开任务管理器，找到“详细信息”页签，看一下有没有nginx.exe，如果有，则右键结束任务
	1.4 在ump-demo文件目录下找到nginx.exe，然后双击，双击后就启动demo了，
	1.5 打开demo页面：[本地ip查看方式：windows键+R，输入cmd，点击确定，在弹出框中输入ipconfig，IPv4地址就是本地ip]。
		1.5.1 功能页面是本地demo页面，通过本地ip:4396访问demo 
		1.5.2 功能页面是在二开服务器上，可通过本地ip:4396/ump访问功能页面。
 2. ### 直接本地加载demo页面。
	2.1 用chrome浏览器直接打开ump-demo/html/index.html文件