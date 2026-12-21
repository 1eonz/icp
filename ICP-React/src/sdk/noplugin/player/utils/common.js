/** 保留旧回调和 DOM 选择方式。播放器不依赖 React 或 Demo 生命周期。 */
/**
 * common utils
 */
import { ACTION_MSG_TYPE } from '../worker/constants';

/** 按原消息约定组装 type 和可选 data。空值仍省略 data，避免改变旧消息形状。 */
export const returnCMDObj = (data, type = ACTION_MSG_TYPE.LOADING.START) => {
  return data ? { type, data } : { type };
};

/**
 * 获取DOM元素
 * @param {string|HTMLElement} elementOrId - DOM元素的id或直接传入的元素
 * @returns {HTMLElement|null} - 返回对应的DOM元素，如果找不到则返回null
 */
export const getDomElement = (elementOrId) => {
  if (typeof elementOrId === 'string') {
    // 如果是字符串，则认为是元素的id
    return document.getElementById(elementOrId);
  } else if (elementOrId instanceof HTMLElement) {
    // 如果是HTMLElement实例，直接返回
    return elementOrId;
  } else {
    // 其他情况，返回null
    return null;
  }
};

/**
 * 工具函数，用于确保函数只执行一次
 * @param {Function} fn 需要执行的函数
 * @returns 返回一个新的函数，该函数只会执行一次
 */
export const onceRunner = (fn) => {
  let executed = false; // 标志变量，记录函数是否已执行
  return function (...args) {
    if (!executed) {
      executed = true;
      return fn(...args); // 执行传入的函数并返回结果
    }
  };
};

/**
 * 工具函数，用于确保函数只执行一次，且可以重置
 * @param {*} fn
 * @returns
 */
export const onceRunnerC = (fn) => {
  let executed = false;
  return {
    execute: function (...args) {
      if (!executed) {
        executed = true;
        return fn(...args);
      }
    },
    reset: function () {
      executed = false;
    },
  };
};
