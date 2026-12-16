/** 三个入口共用的视窗标记。四个取景角与画面中的定位框对应，不依赖站点根路径。 */
export default function Brand() {
  return (
    <svg aria-hidden="true" viewBox="0 0 36 36" width="34" height="34" fill="none">
      <rect width="36" height="36" rx="9" fill="#0b7166" />
      <path d="M8 14V9h6m8 0h6v5M8 22v5h6m8 0h6v-5" stroke="#bcffeb" strokeWidth="2" strokeLinecap="round" />
      <path d="M15 13l8 5-8 5z" fill="white" />
    </svg>
  );
}
