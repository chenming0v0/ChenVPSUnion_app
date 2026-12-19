import { create } from 'zustand'

// 顶栏与懒加载的列表分属不同组件，页面卸载时一起重置筛选入口。
export const useDockerControls = create(() => ({
  category: '',
  filter: '',
  query: '',
  menu: false,
}))
