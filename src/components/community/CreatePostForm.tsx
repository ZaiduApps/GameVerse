'use client';

import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
} from 'react';

import {
  AlertCircle,
  Bold,
  FileText,
  HashIcon,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  PlusCircle,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/context/auth-context';
import { useToast } from '@/hooks/use-toast';
import {
  getCommunityTopicSuggestions,
  quickCreateCommunityTopic,
  type CommunityTopicItem,
} from '@/lib/community-api';
import {
  DEFAULT_COMMUNITY_CONFIG,
  normalizeCommunityConfig,
  type CommunityRuntimeConfig,
} from '@/lib/community-config';
import {
  clearDraft,
  deleteDraftImage,
  putDraftImage,
  pruneExpiredDrafts,
  readDraft,
  readDraftImages,
  resolveDraftKey,
  writeDraft,
  type CommunityDraft,
} from '@/lib/community-draft';
import {
  deletePublishJob,
  processPublishQueue,
  savePublishJob,
  subscribePublishQueue,
  uploadCommunityPostImage,
  type CommunityPublishImage,
  type CommunityPublishJob,
} from '@/lib/community-publish-queue';
import { cn } from '@/lib/utils';

const CommunityEditor = dynamic(() => import('./CommunityEditor'), {
  ssr: false,
});
const AuthModal = dynamic(() => import('@/components/auth/auth-modal'), {
  ssr: false,
});

interface CreatePostFormProps {
  communityConfig?: Partial<CommunityRuntimeConfig>;
  forcedAppId?: string;
  initialContent?: string;
  initialTitle?: string;
  initialTopics?: CommunityTopicItem[];
  mode?: 'create' | 'edit';
  onCancel?: () => void;
  onPosted?: () => void;
  onSubmitPost?: (payload: {
    appId?: string;
    content: string;
    source: string;
    title?: string;
    topicIds?: string[];
    topicNames?: string[];
  }) => Promise<{
    message: string;
    ok: boolean;
    postId?: string;
  }>;
  selectedTopic?: CommunityTopicItem | null;
  suggestedTopics?: CommunityTopicItem[];
  submitLabel?: string;
  submittingLabel?: string;
  surface?: 'card' | 'plain';
  shouldAutoFocus?: boolean;
  onAutoFocusHandled?: () => void;
}

interface LocalImage {
  blob: Blob;
  id: string;
  name: string;
  size: number;
  type: string;
  url: string;
}

interface ParsedContentImage {
  raw: string;
  alt: string;
  url: string;
  localId?: string;
}

const MAX_TOPIC_NAME_LENGTH = 24;
const AUTOSAVE_DELAY_MS = 800;

function createId(prefix: string) {
  const cryptoObject = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (cryptoObject && typeof cryptoObject.randomUUID === 'function') {
    return cryptoObject.randomUUID();
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function extractHashtagNames(text: string): string[] {
  const source = String(text || '');
  const regex = /#([^\s#]{1,24})/g;
  const result = new Set<string>();
  let match: RegExpExecArray | null = null;
  while ((match = regex.exec(source)) !== null) {
    const name = String(match[1] || '').trim();
    if (name) result.add(name);
  }
  return Array.from(result);
}

function countMarkdownImages(text: string) {
  return (String(text || '').match(/!\[[^\]]*\]\(/g) || []).length;
}

function parseContentImages(
  text: string,
  registry: Map<string, LocalImage>,
): ParsedContentImage[] {
  const results: ParsedContentImage[] = [];
  const pattern = /!\[([^\]]*)\]\(([^)\s]+)\)/g;
  let match: RegExpExecArray | null = null;
  while ((match = pattern.exec(String(text || ''))) !== null) {
    const url = String(match[2] || '').trim();
    if (!url) continue;
    let localId: string | undefined;
    for (const [id, img] of registry.entries()) {
      if (img.url === url || url === `local-image://${id}`) {
        localId = id;
        break;
      }
    }
    results.push({
      raw: match[0],
      alt: String(match[1] || '').trim(),
      url,
      localId,
    });
  }
  return results;
}

function upsertTopic(
  list: CommunityTopicItem[],
  item: CommunityTopicItem,
): CommunityTopicItem[] {
  const id = String(item?._id || '').trim();
  if (!id) return list;
  if (list.some((topic) => String(topic._id) === id)) return list;
  return [...list, item];
}

function normalizeTopicList(
  input: CommunityTopicItem[] | undefined,
): CommunityTopicItem[] {
  const result: CommunityTopicItem[] = [];
  for (const topic of input || []) {
    const id = String(topic?._id || '').trim();
    if (!id) continue;
    if (result.some((item) => String(item._id || '').trim() === id)) continue;
    result.push({
      ...topic,
      _id: id,
      app_id: String(topic?.app_id || '').trim() || undefined,
      name: String(topic?.name || '').trim() || id,
      slug: String(topic?.slug || '').trim() || id,
    });
  }
  return result;
}

function formatDraftTime(timestamp: number) {
  try {
    return new Date(timestamp).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function dedupeClipboardFiles(files: File[]): File[] {
  const seen = new Set<string>();
  const unique: File[] = [];
  for (const file of files) {
    const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(file);
  }
  return unique;
}

export default function CreatePostForm({
  communityConfig,
  forcedAppId,
  initialContent = '',
  initialTitle = '',
  initialTopics,
  mode = 'create',
  onCancel,
  onPosted,
  onSubmitPost,
  selectedTopic,
  suggestedTopics = [],
  submitLabel,
  submittingLabel,
  surface = 'card',
  shouldAutoFocus = false,
  onAutoFocusHandled,
}: CreatePostFormProps) {
  const { user, token, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const config = useMemo(
    () => normalizeCommunityConfig({ ...DEFAULT_COMMUNITY_CONFIG, ...communityConfig }),
    [communityConfig],
  );

  const [title, setTitle] = useState(() => String(initialTitle || ''));
  const [content, setContent] = useState(() => String(initialContent || ''));
  const [editorMarkdown, setEditorMarkdown] = useState(() => String(initialContent || ''));
  const [editorKey, setEditorKey] = useState(0);
  const [composerMode, setComposerMode] = useState<'quick' | 'rich'>(() =>
    mode === 'edit' ? 'rich' : 'quick',
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedTopics, setSelectedTopics] = useState<CommunityTopicItem[]>(
    () => normalizeTopicList(initialTopics),
  );
  const [topicQuery, setTopicQuery] = useState('');
  const [topicSuggestions, setTopicSuggestions] = useState<CommunityTopicItem[]>([]);
  const [isSuggestingTopic, setIsSuggestingTopic] = useState(false);
  const [isCreatingTopic, setIsCreatingTopic] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [draftCandidate, setDraftCandidate] = useState<CommunityDraft | null>(null);
  const [isReadingDraft, setIsReadingDraft] = useState(false);

  const imagesRef = useRef(new Map<string, LocalImage>());
  const quickTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const draftKey = useMemo(() => resolveDraftKey(user?._id), [user?._id]);

  const resolvedAppId = useMemo(() => {
    const fixedAppId = String(forcedAppId || '').trim();
    if (fixedAppId) return fixedAppId;
    const selectedAppId = String(selectedTopic?.app_id || '').trim();
    if (selectedAppId) return selectedAppId;
    for (const topic of selectedTopics) {
      const topicAppId = String(topic?.app_id || '').trim();
      if (topicAppId) return topicAppId;
    }
    return '';
  }, [forcedAppId, selectedTopic, selectedTopics]);

  const imageCount = useMemo(() => countMarkdownImages(content), [content]);
  const previewImages = useMemo(
    () => parseContentImages(content, imagesRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content, editorKey],
  );

  const quickPickTopics = useMemo(() => {
    const selectedIds = new Set(selectedTopics.map((item) => String(item._id || '').trim()));
    return (suggestedTopics || [])
      .filter((item) => {
        const id = String(item?._id || '').trim();
        return Boolean(id) && !selectedIds.has(id);
      })
      .slice(0, 5);
  }, [selectedTopics, suggestedTopics]);

  useEffect(() => {
    if (!selectedTopic?._id) return;
    setSelectedTopics((prev) => upsertTopic(prev, selectedTopic));
  }, [selectedTopic]);

  useEffect(() => {
    if (!shouldAutoFocus) return;
    if (composerMode === 'quick') {
      quickTextareaRef.current?.focus();
    }
    onAutoFocusHandled?.();
  }, [composerMode, onAutoFocusHandled, shouldAutoFocus]);

  useEffect(() => {
    if (mode === 'edit') return;
    void pruneExpiredDrafts();
    const draft = readDraft(draftKey);
    if (draft && (draft.title.trim() || draft.content.trim())) {
      setDraftCandidate(draft);
    }
  }, [draftKey, mode]);

  useEffect(() => {
    if (mode === 'edit') return;
    if (!title.trim() && !content.trim() && selectedTopics.length === 0) return;
    const timer = window.setTimeout(() => {
      writeDraft(draftKey, {
        version: 1,
        userId: String(user?._id || ''),
        title,
        content: toStoredContent(content),
        topicIds: selectedTopics.map((topic) => String(topic?._id || '')).filter(Boolean),
        topicNames: selectedTopics.map((topic) => String(topic?.name || '')).filter(Boolean),
        updatedAt: Date.now(),
      });
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [content, draftKey, mode, selectedTopics, title, user?._id]);

  useEffect(() => {
    const registry = imagesRef.current;
    return () => {
      for (const image of registry.values()) {
        URL.revokeObjectURL(image.url);
      }
      registry.clear();
    };
  }, []);

  useEffect(
    () =>
      subscribePublishQueue((event) => {
        if (event.type === 'edit_job') {
          void restoreFromJob(event.job);
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    let active = true;
    const keyword = String(topicQuery || '').trim();
    if (!keyword) {
      setTopicSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setIsSuggestingTopic(true);
      const list = await getCommunityTopicSuggestions({
        q: keyword,
        limit: 8,
        appId: resolvedAppId || undefined,
      });
      if (!active) return;
      setTopicSuggestions(list);
      setIsSuggestingTopic(false);
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [resolvedAppId, topicQuery]);

  function toStoredContent(text: string) {
    let next = String(text || '');
    for (const image of imagesRef.current.values()) {
      if (image.url && next.includes(image.url)) {
        next = next.split(image.url).join(`local-image://${image.id}`);
      }
    }
    return next;
  }

  async function handleImageFile(file: File) {
    if (!file.type.startsWith('image/')) {
      throw new Error('仅支持图片文件');
    }
    if (file.size > config.max_image_bytes) {
      throw new Error(`单张图片不能超过 ${Math.round(config.max_image_bytes / 1024 / 1024)}MB`);
    }
    if (countMarkdownImages(content) >= config.max_images || imagesRef.current.size >= config.max_images + 4) {
      throw new Error(`最多上传 ${config.max_images} 张图片`);
    }
    const id = createId('img');
    const url = URL.createObjectURL(file);
    imagesRef.current.set(id, {
      blob: file,
      id,
      name: file.name || 'image',
      size: file.size,
      type: file.type,
      url,
    });
    await putDraftImage(
      draftKey,
      { id, name: file.name || 'image', size: file.size, type: file.type },
      file,
    );
    return url;
  }

  const insertTextAtCursor = useCallback(
    (snippet: string) => {
      const textarea = quickTextareaRef.current;
      if (!textarea) {
        setContent((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${snippet}`);
        return;
      }
      const start = textarea.selectionStart ?? content.length;
      const end = textarea.selectionEnd ?? content.length;
      const before = content.slice(0, start);
      const after = content.slice(end);
      const next = `${before}${snippet}${after}`;
      setContent(next);
      window.requestAnimationFrame(() => {
        textarea.focus();
        const cursorPos = start + snippet.length;
        textarea.setSelectionRange(cursorPos, cursorPos);
      });
    },
    [content],
  );

  const insertImageFilesIntoQuickComposer = async (files: File[]) => {
    if (files.length === 0) return;
    const insertedUrls: string[] = [];
    let currentCount = countMarkdownImages(content);
    for (const file of files) {
      if (currentCount >= config.max_images) {
        toast({
          title: '图片达到上限',
          description: `最多上传 ${config.max_images} 张图片`,
          variant: 'destructive',
        });
        break;
      }
      try {
        const url = await handleImageFile(file);
        insertedUrls.push(url);
        currentCount += 1;
      } catch (error) {
        toast({
          title: '图片处理失败',
          description: String((error as Error)?.message || '请稍后重试'),
          variant: 'destructive',
        });
      }
    }
    if (insertedUrls.length > 0) {
      const markdown = insertedUrls.map((url) => `![](${url})`).join('\n');
      insertTextAtCursor(
        content.trim() && !content.endsWith('\n') ? `\n${markdown}\n` : `${markdown}\n`,
      );
      toast({
        title: `已添加 ${insertedUrls.length} 张图片`,
        description: '发布时将自动异步上传，无需等待。',
      });
    }
  };

  const handleQuickRemoveImage = async (item: ParsedContentImage) => {
    const next = content
      .replace(item.raw, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    setContent(next);
    setEditorMarkdown(next);
    if (composerMode === 'rich') {
      setEditorKey((prev) => prev + 1);
    }
    if (item.localId) {
      const local = imagesRef.current.get(item.localId);
      if (local) {
        URL.revokeObjectURL(local.url);
        imagesRef.current.delete(item.localId);
      }
      await deleteDraftImage(draftKey, item.localId).catch(() => {});
    }
  };

  const handleQuickPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const fromItems = Array.from(event.clipboardData?.items || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));
    const fromFiles = Array.from(event.clipboardData?.files || []).filter((file) =>
      file.type.startsWith('image/'),
    );
    const files = dedupeClipboardFiles(fromItems.length > 0 ? fromItems : fromFiles);
    if (files.length === 0) return;
    event.preventDefault();
    void insertImageFilesIntoQuickComposer(files);
  };

  const handleComposerDrop = (event: DragEvent<HTMLDivElement>) => {
    setIsDragOver(false);
    if (composerMode !== 'quick') return;
    const files = dedupeClipboardFiles(
      Array.from(event.dataTransfer?.files || []).filter((file) =>
        file.type.startsWith('image/'),
      ),
    );
    if (files.length === 0) return;
    event.preventDefault();
    void insertImageFilesIntoQuickComposer(files);
  };

  const handleSwitchMode = (nextMode: 'quick' | 'rich') => {
    if (nextMode === composerMode) return;
    if (nextMode === 'rich') {
      setEditorMarkdown(content);
      setEditorKey((prev) => prev + 1);
    }
    setComposerMode(nextMode);
  };

  async function restoreDraft(draft: CommunityDraft) {
    setIsReadingDraft(true);
    try {
      let restoredContent = draft.content;
      const storedImages = await readDraftImages(draftKey);
      for (const [id, record] of storedImages) {
        const url = URL.createObjectURL(record.blob);
        imagesRef.current.set(id, {
          blob: record.blob,
          id,
          name: record.meta.name,
          size: record.meta.size,
          type: record.meta.type,
          url,
        });
        restoredContent = restoredContent
          .split(`local-image://${id}`)
          .join(url);
      }
      setTitle(draft.title);
      setContent(restoredContent);
      setEditorMarkdown(restoredContent);
      setSelectedTopics(
        draft.topicIds.map((id, index) => ({
          _id: id,
          name: draft.topicNames[index] || id,
          slug: id,
        })) as CommunityTopicItem[],
      );
      setEditorKey((prev) => prev + 1);
      setDraftCandidate(null);
    } finally {
      setIsReadingDraft(false);
    }
  }

  async function discardDraft() {
    if (draftCandidate) {
      await clearDraft(draftKey);
    }
    setDraftCandidate(null);
  }

  async function restoreFromJob(job: CommunityPublishJob) {
    const restoredImages = new Map<string, LocalImage>();
    let restoredContent = job.content;
    for (const image of job.images) {
      const url = URL.createObjectURL(image.blob);
      restoredImages.set(image.id, { ...image, url });
      restoredContent = restoredContent
        .split(`local-image://${image.id}`)
        .join(url);
    }
    imagesRef.current = restoredImages;
    setTitle(job.title);
    setContent(restoredContent);
    setEditorMarkdown(restoredContent);
    setSelectedTopics(
      job.topicIds.map((id, index) => ({
        _id: id,
        name: job.topicNames[index] || id,
        slug: id,
      })) as CommunityTopicItem[],
    );
    setEditorKey((prev) => prev + 1);
    await deletePublishJob(job.id);
    toast({ title: '已恢复到编辑器', description: '请修改后重新发布。' });
  }

  function resetComposer() {
    for (const image of imagesRef.current.values()) {
      URL.revokeObjectURL(image.url);
    }
    imagesRef.current.clear();
    setTitle('');
    setContent('');
    setEditorMarkdown('');
    setSelectedTopics([]);
    setTopicQuery('');
    setEditorKey((prev) => prev + 1);
  }

  function handlePickTopic(topic: CommunityTopicItem) {
    setSelectedTopics((prev) => upsertTopic(prev, topic));
    setTopicQuery('');
    setTopicSuggestions([]);
  }

  function handleRemoveTopic(topicId: string) {
    const id = String(topicId || '').trim();
    if (!id) return;
    setSelectedTopics((prev) => prev.filter((item) => String(item._id) !== id));
  }

  async function handleQuickCreateTopic() {
    const keyword = String(topicQuery || '').trim();
    if (!keyword) {
      toast({ title: '请先输入话题关键字', variant: 'destructive' });
      return;
    }
    if (!isAuthenticated || !token) {
      setAuthOpen(true);
      return;
    }
    setIsCreatingTopic(true);
    const result = await quickCreateCommunityTopic({
      token,
      name: keyword.slice(0, MAX_TOPIC_NAME_LENGTH),
      appId: resolvedAppId || undefined,
    });
    setIsCreatingTopic(false);
    if (!result.ok || !result.topic) {
      toast({ title: '创建失败', description: result.message, variant: 'destructive' });
      return;
    }
    handlePickTopic(result.topic);
    toast({
      title: result.created ? '话题创建成功' : '已使用现有话题',
      description: `#${result.topic.name}`,
    });
  }

  async function submitEdit() {
    const trimmedContent = String(content || '').trim();
    if (!trimmedContent || !token || !onSubmitPost) {
      toast({ title: '帖子内容不能为空', variant: 'destructive' });
      return;
    }
    setIsSubmitting(true);
    try {
      let finalContent = trimmedContent;
      for (const image of imagesRef.current.values()) {
        const marker = `local-image://${image.id}`;
        if (!finalContent.includes(marker) && !finalContent.includes(image.url)) continue;
        const url = await uploadCommunityPostImage(token, image);
        finalContent = finalContent
          .split(marker)
          .join(url)
          .split(image.url)
          .join(url);
      }
      const hashtagNames = Array.from(
        new Set([
          ...extractHashtagNames(finalContent),
          ...selectedTopics.map((topic) => String(topic?.name || '').trim()).filter(Boolean),
        ]),
      );
      const result = await onSubmitPost({
        title: String(title || '').trim() || undefined,
        content: finalContent,
        topicIds: selectedTopics.map((topic) => String(topic?._id || '').trim()).filter(Boolean),
        topicNames: hashtagNames,
        source: 'web',
        appId: resolvedAppId || undefined,
      });
      if (!result.ok) {
        toast({ title: '保存失败', description: result.message, variant: 'destructive' });
        return;
      }
      await clearDraft(draftKey);
      onPosted?.();
    } catch (error) {
      toast({
        title: '保存失败',
        description: String((error as Error)?.message || '请稍后重试'),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmitPost() {
    if (isSubmitting) return;
    if (mode === 'edit') {
      await submitEdit();
      return;
    }
    const trimmedContent = String(content || '').trim();
    if (!trimmedContent) {
      toast({ title: '帖子内容不能为空', variant: 'destructive' });
      return;
    }
    if (!isAuthenticated || !token || !user?._id) {
      setAuthOpen(true);
      return;
    }
    if (trimmedContent.length > config.max_content_chars) {
      toast({
        title: '正文过长',
        description: `最多 ${config.max_content_chars} 个字符`,
        variant: 'destructive',
      });
      return;
    }
    if (imageCount > config.max_images) {
      toast({
        title: '图片过多',
        description: `最多 ${config.max_images} 张图片`,
        variant: 'destructive',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const storedContent = toStoredContent(trimmedContent);
      const hashtagNames = Array.from(
        new Set([
          ...extractHashtagNames(trimmedContent),
          ...selectedTopics.map((topic) => String(topic?.name || '').trim()).filter(Boolean),
        ]),
      );
      const images: CommunityPublishImage[] = Array.from(imagesRef.current.values())
        .filter((image) => storedContent.includes(`local-image://${image.id}`))
        .map((image) => ({
          blob: image.blob,
          id: image.id,
          name: image.name,
          size: image.size,
          type: image.type,
        }));
      const job: CommunityPublishJob = {
        id: createId('post'),
        userId: String(user._id),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        status: 'pending',
        attempts: 0,
        title: String(title || '').trim(),
        content: storedContent,
        topicIds: selectedTopics.map((topic) => String(topic?._id || '').trim()).filter(Boolean),
        topicNames: hashtagNames,
        appId: resolvedAppId || undefined,
        source: 'web',
        images,
      };
      await savePublishJob(job);
      await clearDraft(draftKey);
      setDraftCandidate(null);
      resetComposer();
      void processPublishQueue(String(user._id), token);
      toast({
        title: config.auto_publish ? '发布成功' : '已提交审核',
        description: '图片会在后台上传，无需停留本页。',
      });
    } catch (error) {
      toast({
        title: '发布失败',
        description: String((error as Error)?.message || '请稍后重试'),
        variant: 'destructive',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  const submitText = isSubmitting
    ? submittingLabel || (mode === 'edit' ? '保存中...' : '发布中...')
    : submitLabel || (mode === 'edit' ? '保存修改' : '发布动态');

  const contentNode = (
    <div
      className={cn(
        'relative transition-colors',
        isDragOver && 'ring-2 ring-primary/40 ring-offset-2',
      )}
      onDragOver={(event) => {
        if (composerMode !== 'quick') return;
        if (Array.from(event.dataTransfer?.items || []).some((item) => item.kind === 'file')) {
          event.preventDefault();
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleComposerDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        aria-label="选择帖子配图"
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = '';
          if (files.length > 0) {
            void insertImageFilesIntoQuickComposer(files);
          }
        }}
      />

      {draftCandidate ? (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-2 border-b border-primary/20 bg-primary/5 px-4 py-2 text-xs',
            surface === 'plain' && 'mb-3 rounded-xl border',
          )}
        >
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <RotateCcw className="h-3.5 w-3.5 text-primary" />
            发现 {formatDraftTime(draftCandidate.updatedAt)} 的本地草稿
          </span>
          <span className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 rounded-lg px-2 text-xs"
              disabled={isReadingDraft}
              onClick={() => void discardDraft()}
            >
              丢弃
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 rounded-lg px-2.5 text-xs"
              disabled={isReadingDraft}
              onClick={() => void restoreDraft(draftCandidate)}
            >
              {isReadingDraft ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : null}
              恢复草稿
            </Button>
          </span>
        </div>
      ) : null}

      <div className={surface === 'card' ? 'space-y-3 p-4 sm:p-5' : 'space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Avatar className="h-9 w-9 border border-border/60">
              <AvatarImage
                src={user?.avatar || '/favicon.ico'}
                alt={user?.name || user?.username || '当前用户'}
                data-ai-hint="user avatar current"
              />
              <AvatarFallback>
                {(user?.name || user?.username || '我').slice(0, 1)}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">
                {user?.name || user?.username || '发布社区动态'}
              </p>
              <p className="text-[11px] text-muted-foreground">
                支持 Markdown · Ctrl+V 直接粘贴截图或拖拽配图
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center rounded-xl border border-border/60 bg-muted/50 p-0.5 text-xs"
            role="tablist"
            aria-label="编辑器模式"
          >
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'quick'}
              onClick={() => handleSwitchMode('quick')}
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                composerMode === 'quick'
                  ? 'bg-background text-primary shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              快捷图文
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={composerMode === 'rich'}
              onClick={() => handleSwitchMode('rich')}
              className={cn(
                'inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition-colors',
                composerMode === 'rich'
                  ? 'bg-background text-primary shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <FileText className="h-3.5 w-3.5" />
              富文本排版
            </button>
          </div>
        </div>

        <Input
          type="text"
          placeholder="加个醒目的标题（可选，回车或直接写正文）"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="h-10 rounded-xl border-border/60 bg-muted/25 px-3 text-sm font-medium focus-visible:border-primary/60 focus-visible:bg-background"
        />

        {composerMode === 'quick' ? (
          <div className="space-y-2.5">
            <div
              className={cn(
                'rounded-xl border bg-background transition-colors focus-within:border-primary/50',
                isDragOver ? 'border-dashed border-primary bg-primary/5' : 'border-border/60',
              )}
            >
              <Textarea
                ref={quickTextareaRef}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                onPaste={handleQuickPaste}
                onKeyDown={(event) => {
                  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                    event.preventDefault();
                    void handleSubmitPost();
                  }
                }}
                disabled={isSubmitting}
                rows={4}
                placeholder="分享游戏攻略、实机体验或求助反馈... 直接 Ctrl+V 粘贴截图，或拖拽图片到这里"
                className="min-h-[108px] resize-y border-0 bg-transparent px-3.5 py-3 text-sm leading-6 shadow-none focus-visible:ring-0"
              />

              {previewImages.length > 0 ? (
                <div className="border-t border-border/50 bg-muted/20 px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {previewImages.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        className="group relative h-20 w-20 overflow-hidden rounded-xl border border-border/60 bg-background"
                      >
                        <img
                          src={img.url}
                          alt={img.alt || `已添加配图 ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] text-white">
                          {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleQuickRemoveImage(img)}
                          aria-label={`移除第 ${idx + 1} 张图片`}
                          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white transition-colors hover:bg-destructive"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                    {imageCount < config.max_images ? (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border/70 bg-background text-xs text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary"
                      >
                        <Plus className="h-4 w-4" />
                        <span>加图</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isSubmitting || imageCount >= config.max_images}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 rounded-xl border-border/60 px-2.5 text-xs"
                >
                  <ImagePlus className="mr-1.5 h-3.5 w-3.5 text-primary" />
                  配图 ({imageCount}/{config.max_images})
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isSubmitting}
                  onClick={() => insertTextAtCursor(' **加粗文字** ')}
                  className="h-8 rounded-xl px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Bold className="mr-1 h-3.5 w-3.5" />
                  加粗
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isSubmitting}
                  onClick={() => insertTextAtCursor(' [链接说明](https://) ')}
                  className="h-8 rounded-xl px-2 text-xs text-muted-foreground hover:text-foreground"
                >
                  <Link2 className="mr-1 h-3.5 w-3.5" />
                  链接
                </Button>
              </div>
              <span className={cn('text-[11px]', content.length > config.max_content_chars && 'text-destructive')}>
                {content.length}/{config.max_content_chars} 字 · Ctrl+Enter 发送
              </span>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <CommunityEditor
              key={editorKey}
              markdown={editorMarkdown}
              onChange={(value) => setContent(value)}
              onImageFile={handleImageFile}
              onError={(message) =>
                toast({ title: '图片处理失败', description: message, variant: 'destructive' })
              }
              disabled={isSubmitting}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>单张 ≤{Math.round(config.max_image_bytes / 1024 / 1024)}MB，支持粘贴/拖拽图片</span>
              <span className={cn(content.length > config.max_content_chars && 'text-destructive')}>
                {imageCount}/{config.max_images} 图 · {content.length}/{config.max_content_chars} 字
              </span>
            </div>
          </div>
        )}

        <div className="space-y-2 rounded-xl border border-border/50 bg-muted/20 p-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {selectedTopics.map((topic) => (
              <Badge
                key={topic._id}
                variant="secondary"
                className="gap-1 rounded-lg border border-primary/20 bg-primary/10 px-2 py-0.5 text-xs text-primary"
              >
                #{topic.name}
                <button
                  type="button"
                  className="rounded-full p-0.5 hover:bg-primary/15"
                  onClick={() => handleRemoveTopic(topic._id)}
                  aria-label="移除话题"
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))}

            <div className="relative flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2 py-1">
              <HashIcon className="h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={topicQuery}
                onChange={(event) => setTopicQuery(event.target.value)}
                placeholder="搜索或新建话题"
                className="h-5 w-36 border-0 bg-transparent p-0 text-xs shadow-none focus-visible:ring-0"
              />
              {isSuggestingTopic ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              ) : null}
            </div>
          </div>

          {quickPickTopics.length > 0 && !topicQuery.trim() ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground">推荐话题：</span>
              {quickPickTopics.map((topic) => (
                <button
                  key={`suggest-${topic._id}`}
                  type="button"
                  onClick={() => handlePickTopic(topic)}
                  className="rounded-lg border border-border/60 bg-background px-2 py-0.5 text-[11px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
                >
                  + #{topic.name}
                </button>
              ))}
            </div>
          ) : null}

          {topicQuery.trim() ? (
            <div className="rounded-xl border border-border/60 bg-background p-2">
              {topicSuggestions.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {topicSuggestions.map((topic) => (
                    <Button
                      key={topic._id}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-lg px-2 text-xs"
                      onClick={() => handlePickTopic(topic)}
                    >
                      #{topic.name}
                    </Button>
                  ))}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>暂无匹配话题</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-lg px-2 text-xs"
                    disabled={isCreatingTopic}
                    onClick={() => void handleQuickCreateTopic()}
                  >
                    {isCreatingTopic ? (
                      <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PlusCircle className="mr-1 h-3.5 w-3.5" />
                    )}
                    快捷创建
                  </Button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div
        className={cn(
          'flex items-center justify-between gap-3 border-t border-border/50',
          surface === 'card' ? 'bg-muted/15 px-4 py-3 sm:px-5' : 'pt-3',
        )}
      >
        <div className="flex items-center text-xs text-muted-foreground">
          {config.auto_publish ? (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--tone-green))]" />
              发布后立即公开展示
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              提交后进入审核，通过后公开
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onCancel ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onCancel}
              disabled={isSubmitting}
              className="h-9 rounded-xl px-3"
            >
              取消
            </Button>
          ) : null}
          <Button
            size="sm"
            onClick={() => void handleSubmitPost()}
            disabled={!content.trim() || isSubmitting}
            className="h-9 rounded-xl px-4 font-medium"
          >
            {isSubmitting ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-1.5 h-4 w-4" />
            )}
            {submitText}
          </Button>
        </div>
      </div>

      {authOpen ? <AuthModal open={authOpen} onOpenChange={setAuthOpen} /> : null}
    </div>
  );

  if (surface === 'plain') {
    return <div className="space-y-3">{contentNode}</div>;
  }

  return (
    <Card className="overflow-hidden rounded-2xl border-border/60 shadow-sm">
      <CardContent className="p-0">{contentNode}</CardContent>
    </Card>
  );
}
