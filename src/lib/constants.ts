import type { ActivityInput } from './types';

/** First eight follow the validated categorical order; the rest extend the choice. */
export const ACTIVITY_COLORS = [
  '#2a78d6',
  '#eb6834',
  '#1baf7a',
  '#eda100',
  '#e87ba4',
  '#008300',
  '#4a3aa7',
  '#e34948',
  '#0e8fa0',
  '#8a5a2b',
  '#64748b',
  '#a855f7',
];

export interface Suggestion {
  category: string;
  items: Array<Pick<ActivityInput, 'name' | 'tracking_type' | 'unit' | 'direction' | 'icon'>>;
}

/**
 * Optional ideas offered during onboarding. They are never created automatically:
 * nothing is tracked until the user selects it, and every field stays editable afterwards.
 */
export const SUGGESTIONS: Suggestion[] = [
  {
    category: 'Work & learning',
    items: [
      { name: 'Focused study', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'graduation' },
      { name: 'Coding', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'code' },
      { name: 'Office work', tracking_type: 'duration', unit: 'hours', direction: 'neutral', icon: 'briefcase' },
      { name: 'Reading', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'book' },
    ],
  },
  {
    category: 'Health & fitness',
    items: [
      { name: 'Gym', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'dumbbell' },
      { name: 'Walking', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'footprints' },
      { name: 'Running', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'bike' },
      { name: 'Yoga', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'flower' },
    ],
  },
  {
    category: 'Rest & wellbeing',
    items: [
      { name: 'Sleep', tracking_type: 'duration', unit: 'hours', direction: 'neutral', icon: 'moon' },
      { name: 'Meditation', tracking_type: 'checkbox', unit: null, direction: 'positive', icon: 'brain' },
      { name: 'Relaxation', tracking_type: 'duration', unit: 'minutes', direction: 'neutral', icon: 'coffee' },
    ],
  },
  {
    category: 'Digital habits',
    items: [
      { name: 'Social media', tracking_type: 'duration', unit: 'minutes', direction: 'negative', icon: 'phone' },
      { name: 'Gaming', tracking_type: 'duration', unit: 'minutes', direction: 'neutral', icon: 'gamepad' },
      { name: 'TV', tracking_type: 'duration', unit: 'minutes', direction: 'neutral', icon: 'tv' },
    ],
  },
  {
    category: 'Personal life',
    items: [
      { name: 'Cooking', tracking_type: 'duration', unit: 'minutes', direction: 'neutral', icon: 'utensils' },
      { name: 'Family time', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'users' },
      { name: 'Hobbies', tracking_type: 'duration', unit: 'minutes', direction: 'positive', icon: 'palette' },
    ],
  },
];

export const TRACKING_TYPE_INFO = {
  duration: { label: 'Duration', blurb: 'Time spent, e.g. 90 minutes of study' },
  count: { label: 'Count', blurb: 'A quantity, e.g. 20 pages or 3 problems' },
  checkbox: { label: 'Checkbox', blurb: 'Did it happen? e.g. a routine or a break' },
} as const;

export const DIRECTION_INFO = {
  positive: { label: 'Positive', blurb: 'More is better. The target is a goal to reach.' },
  neutral: { label: 'Neutral', blurb: 'Just keep track. The target is a reference.' },
  negative: { label: 'Negative', blurb: 'Less is better. The target is a daily limit.' },
} as const;
