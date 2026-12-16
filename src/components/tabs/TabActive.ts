import { createContext, useContext } from "react";

/** 内容所在的标签是否正在显示；不在标签里的内容恒为 true。隐藏的标签不响应全局快捷键。 */
export const TabActiveContext = createContext(true);

export function useTabActive(): boolean {
  return useContext(TabActiveContext);
}
