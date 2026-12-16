// 美化打印实现方法
const prettyLog = () => {
  const isProduction = import.meta.env.MODE === 'production';

  const isEmpty = value => {
    return value == null || value === undefined || value === '';
  };
  const prettyPrint = (title, text, color) => {
    if (isProduction) return;
    console.log(
      `%c ${title} %c ${text} %c`,
      `background:${color};border:1px solid ${color}; padding: 1px; border-radius: 2px 0 0 2px; color: #fff;`,
      `border:1px solid ${color}; padding: 1px; border-radius: 0 2px 2px 0; color: ${color};`,
      'background:transparent'
    );
  };
  const info = (textOrTitle, content = '') => {
    const title = isEmpty(content) ? 'Info' : textOrTitle;
    const text = isEmpty(content) ? textOrTitle : content;
    prettyPrint(title, text, '#909399');
  };
  const error = (textOrTitle, content = '') => {
    const title = isEmpty(content) ? 'Error' : textOrTitle;
    const text = isEmpty(content) ? textOrTitle : content;
    prettyPrint(title, text, '#F56C6C');
  };
  const warning = (textOrTitle, content = '') => {
    const title = isEmpty(content) ? 'Warning' : textOrTitle;
    const text = isEmpty(content) ? textOrTitle : content;
    prettyPrint(title, text, '#E6A23C');
  };
  const success = (textOrTitle, content = '') => {
    const title = isEmpty(content) ? 'Success ' : textOrTitle;
    const text = isEmpty(content) ? textOrTitle : content;
    prettyPrint(title, text, '#67C23A');
  };
  const getValueType = value => {
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (Array.isArray(value)) return 'Array';
    if (value instanceof Date) return 'Date';
    if (typeof value === 'object') return 'Object';
    return value.toString();
  };
  const formatValue = value => {
    if (value === null || value === undefined) return '';
    if (typeof value === 'object') return `[${getValueType(value)}]`;
    return value;
  };

  const table = data => {
    if (isProduction) return;

    // 转换单个对象为数组
    const dataArray = Array.isArray(data) ? data : [data];
    if (dataArray.length === 0) return;

    // 获取所有唯一的键
    const keys = Array.from(
      new Set(
        dataArray.reduce((acc, item) => {
          return acc.concat(Object.keys(item));
        }, [])
      )
    );

    // 计算每列的最大宽度
    const colWidths = keys.map(key => {
      const maxContentWidth = Math.max(key.length, ...dataArray.map(row => formatValue(row[key]).toString().length));
      return maxContentWidth;
    });

    // 生成表格样式
    const headerStyle = 'color: white; background-color: black; padding: 2px 4px;';
    const cellStyle = 'color: black; background-color: lightgray; padding: 2px 4px;';

    // 构建样式字符串和格式化字符串
    const styles = [];
    const formatStr = keys
      .map((_, i) => {
        styles.push(headerStyle);
        return `%c${' '.repeat(colWidths[i])}`;
      })
      .join(' ');

    // 打印表头
    console.log(formatStr, ...keys.map((key, i) => headerStyle + `width: ${colWidths[i]}px;`));

    // 打印数据
    const rowStyles = keys.map(() => cellStyle);
    dataArray.forEach((row, rowIndex) => {
      const rowData = keys.map((key, i) => {
        const value = formatValue(row[key]);
        return value.toString().padEnd(colWidths[i]);
      });

      console.log(rowData.map(cell => `%c${cell}`).join(' '), ...rowStyles);
    });
  };
  const picture = (url, scale = 1) => {
    if (isProduction) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      const ctx = c.getContext('2d');
      if (ctx) {
        c.width = img.width;
        c.height = img.height;
        ctx.fillStyle = 'red';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0);
        const dataUri = c.toDataURL('image/png');

        console.log(
          `%c sup?`,
          `font-size: 1px;
                padding: ${Math.floor((img.height * scale) / 2)}px ${Math.floor((img.width * scale) / 2)}px;
                background-image: url(${dataUri});
                background-repeat: no-repeat;
                background-size: ${img.width * scale}px ${img.height * scale}px;
                color: transparent;
                `
        );
      }
    };
    img.src = url;
  };

  return {
    info,
    error,
    warning,
    success,
    table,
    picture
  };
};
const log = prettyLog();
// 创建打印对象
export default log;
