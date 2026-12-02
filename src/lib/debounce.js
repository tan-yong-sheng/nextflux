/**
 * 延迟执行，直到连续 wait 毫秒内没有新的调用。
 * 只实现了项目用到的 trailing 行为，替代 lodash.debounce。
 */
export function debounce(fn, wait) {
  let timer = null;

  const debounced = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };

  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  return debounced;
}
