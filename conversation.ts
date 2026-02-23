import { Message } from './message';

export interface Conversation {
  id: string;
  createdAt: string;
  messages: Message[];
  // room for extra metadata (title, participants, etc.)
}
