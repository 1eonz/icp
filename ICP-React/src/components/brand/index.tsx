/** 三个入口共用的视窗标记。四个取景角与画面中的定位框对应，不依赖站点根路径。 */
export default function Brand() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" width="34" height="34" fill="none">
      <rect width="36" height="36" rx="8" fill="#315ff1" />
      <path d="M7 13V8h6m10 0h6v5M7 23v5h6m10 0h6v-5" stroke="white" strokeWidth="2" strokeLinecap="round" />
      <path d="M12 18h3l2-6 3 12 2-6h3" stroke="#9ffff3" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
