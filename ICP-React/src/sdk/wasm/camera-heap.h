/**
 * 离线编译的两份同工具链计量样本共用。只读取 dlmalloc 提供的总量，不解析堆布局或持有数据指针。
 * 仅编入浏览器测试专用模块，播放器候选、生产入口及 Worker 都不提供该诊断接口。
 */
#include <malloc.h>

extern "C" unsigned int CameraAllocatedBytes() {
  return static_cast<unsigned int>(mallinfo().uordblks);
}
