import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { sanitizeArticleHtml } from "./sanitizeHtml.js";

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

// 同一篇文章的内容在多张卡片、多次渲染之间不变，
// 按内容缓存解析结果，避免重复 sanitize + DOMParser。
// 只缓存小内容，避免把大量 feed 正文留在内存里。
const firstImageCache = new Map();
const FIRST_IMAGE_CACHE_LIMIT = 200;
const FIRST_IMAGE_CACHE_MAX_CONTENT = 64 * 1024;

function cacheFirstImage(content, image) {
  if (content.length > FIRST_IMAGE_CACHE_MAX_CONTENT) return image;
  if (firstImageCache.size >= FIRST_IMAGE_CACHE_LIMIT) {
    firstImageCache.delete(firstImageCache.keys().next().value);
  }
  firstImageCache.set(content, image);
  return image;
}

export function extractFirstImage(article) {
  if (!article?.content) return null;

  // 检查附件中的图片
  if (article.enclosures?.length > 0) {
    const imgEnclosure = article.enclosures.find((enclosure) =>
      enclosure.mime_type?.startsWith("image/"),
    );
    if (imgEnclosure?.url) {
      return imgEnclosure.url;
    }
  }

  const content = article.content;
  if (firstImageCache.has(content)) return firstImageCache.get(content);

  // 没有 <img> 的内容不需要付出解析代价
  // <image> 是 HTML 解析器认的旧式写法，会被解析成 <img>
  if (!/<(img|image)\b/i.test(content)) return cacheFirstImage(content, null);

  // 如果附件中没有图片，则从内容中查找
  // Feed HTML is untrusted, so it is sanitized before it is parsed.
  // DOMParser keeps scripts inert; it does not stop the browser from
  // requesting images it finds, so this is not a network-free boundary.
  const doc = new DOMParser().parseFromString(
    sanitizeArticleHtml(content),
    "text/html",
  );

  const img = doc.querySelector("img");
  return cacheFirstImage(content, img ? img.src : null);
}

export function getFontSizeClass(fontSize) {
  // fontSize 参数单位为 px
  if (fontSize === 14) {
    return "prose-sm"; // 14px
  } else if (fontSize === 16) {
    return "prose-base"; // 16px (默认)
  } else if (fontSize === 18) {
    return "prose-lg"; // 18px
  } else if (fontSize === 20) {
    return "prose-xl"; // 20px
  } else {
    return "prose-2xl"; // 24px
  }
}

// 清理标题中的HTML标签
export function cleanTitle(title) {
  if (!title) return "";

  // 创建临时DOM元素
  const div = document.createElement("div");
  div.innerHTML = title;

  // 获取纯文本内容
  const cleanText = div.textContent || div.innerText || "";

  // 替换多余的空白字符
  return cleanText.replace(/\s+/g, " ").trim();
}

// 获取html文本内容
export function extractTextFromHtml(html) {
  if (!html) {
    return "";
  }

  return html
    .replace(/<[^>]*>/g, "") // Remove all HTML tags
    .replace(/&nbsp;/g, " ") // Replace space entities
    .replace(/&#(\d+);/g, (_match, dec) => String.fromCharCode(dec)) // Handle numeric HTML entities
    .replace(/&([a-z]+);/g, (_match, entity) => {
      // Handle named HTML entities
      const entities = {
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        apos: "'",
      };
      return entities[entity] || "";
    })
    .trim();
}
