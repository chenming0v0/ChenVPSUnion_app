import type { User } from '../../api/types'

export function AccountAvatar({ user }: { user: Pick<User, 'name' | 'role'> & { avatar?: string } }) {
  const src = user.avatar?.startsWith('data:image/jpeg;base64,')
    ? user.avatar
    : user.role === 'Owner' ? '/assets/avatar-owner.png' : null
  return src ? <img className="avatar-img" src={src} alt="" draggable={false} /> : Array.from(user.name)[0]
}
