import type { ComponentType, CSSProperties } from 'react';
import {
  Activity as ActivityIcon,
  Bike,
  BookOpen,
  Brain,
  Briefcase,
  Camera,
  Code,
  Coffee,
  Droplet,
  Dumbbell,
  Flower2,
  Footprints,
  Gamepad2,
  GraduationCap,
  Heart,
  Languages,
  Laptop,
  Leaf,
  Moon,
  Music,
  Palette,
  Smartphone,
  Sun,
  Target,
  Timer,
  Tv,
  Users,
  Utensils,
  Wallet,
} from 'lucide-react';

type IconType = ComponentType<{ size?: number; 'aria-hidden'?: boolean; strokeWidth?: number }>;

export const ICONS: Record<string, { label: string; Icon: IconType }> = {
  activity: { label: 'Activity', Icon: ActivityIcon },
  book: { label: 'Book', Icon: BookOpen },
  brain: { label: 'Mind', Icon: Brain },
  briefcase: { label: 'Work', Icon: Briefcase },
  camera: { label: 'Camera', Icon: Camera },
  code: { label: 'Code', Icon: Code },
  coffee: { label: 'Coffee', Icon: Coffee },
  droplet: { label: 'Water', Icon: Droplet },
  dumbbell: { label: 'Gym', Icon: Dumbbell },
  flower: { label: 'Yoga', Icon: Flower2 },
  footprints: { label: 'Walking', Icon: Footprints },
  gamepad: { label: 'Gaming', Icon: Gamepad2 },
  graduation: { label: 'Study', Icon: GraduationCap },
  heart: { label: 'Heart', Icon: Heart },
  languages: { label: 'Language', Icon: Languages },
  laptop: { label: 'Laptop', Icon: Laptop },
  leaf: { label: 'Nature', Icon: Leaf },
  moon: { label: 'Sleep', Icon: Moon },
  music: { label: 'Music', Icon: Music },
  palette: { label: 'Creative', Icon: Palette },
  bike: { label: 'Cycling or running', Icon: Bike },
  phone: { label: 'Phone', Icon: Smartphone },
  sun: { label: 'Outdoors', Icon: Sun },
  target: { label: 'Goal', Icon: Target },
  timer: { label: 'Timer', Icon: Timer },
  tv: { label: 'TV', Icon: Tv },
  users: { label: 'People', Icon: Users },
  utensils: { label: 'Cooking', Icon: Utensils },
  wallet: { label: 'Money', Icon: Wallet },
};

export function Badge({
  color,
  icon,
  name,
  size = 'md',
}: {
  color: string;
  icon: string | null;
  name?: string;
  size?: 'sm' | 'md';
}) {
  const Icon = (icon && ICONS[icon]?.Icon) || null;
  const style: CSSProperties = { background: color };
  return (
    <span className={`badge ${size === 'sm' ? 'sm' : ''}`} style={style} aria-hidden="true">
      {Icon ? (
        <Icon size={size === 'sm' ? 13 : 18} aria-hidden strokeWidth={2} />
      ) : name ? (
        <span style={{ fontWeight: 700, fontSize: size === 'sm' ? 11 : 14 }}>{name.trim().charAt(0).toUpperCase()}</span>
      ) : null}
    </span>
  );
}
