import { describe, expect, it, vi } from 'vitest';
import { MAX_ATTACHMENT_BYTES, rebaseSignedUrl, uploadAttachment } from './attachmentUpload';

const file = (size: number) => new File([new Uint8Array(size)], 'photo.png', { type: 'image/png' });

describe('uploadAttachment', () => {
  it('sends the file and its conversation to the backend, never to storage directly', async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: { path: 'c1/1.png', signedUrl: 'http://internal:8000/storage/v1/object/sign/chat-attachments/c1/1.png?token=t' },
      error: null,
    });
    const result = await uploadAttachment(file(10), { conversationId: 'c1' }, invoke, 'https://app.example/_port_8001/');

    expect(invoke).toHaveBeenCalledTimes(1);
    const [name, options] = invoke.mock.calls[0];
    expect(name).toBe('widget-upload-attachment');
    const form = options.body as FormData;
    expect(form.get('conversationId')).toBe('c1');
    expect(form.get('ticketId')).toBeNull();
    expect(result).toEqual({
      path: 'c1/1.png',
      signedUrl: 'https://app.example/_port_8001/storage/v1/object/sign/chat-attachments/c1/1.png?token=t',
    });
  });

  it('refuses files over 10MB before calling the backend', async () => {
    const invoke = vi.fn();
    await expect(uploadAttachment(file(MAX_ATTACHMENT_BYTES + 1), { ticketId: 't1' }, invoke))
      .rejects.toThrow('File size must be less than 10MB');
    expect(invoke).not.toHaveBeenCalled();
  });

  it('fails when the backend refuses the upload', async () => {
    const invoke = vi.fn().mockResolvedValue({ data: null, error: new Error('403') });
    await expect(uploadAttachment(file(10), { ticketId: 't1' }, invoke)).rejects.toThrow('Failed to upload file');
  });
});

describe('rebaseSignedUrl', () => {
  it('keeps the link unchanged without a backend address', () => {
    expect(rebaseSignedUrl('https://x.example/storage/v1/object/sign/a?token=t', '')).toBe('https://x.example/storage/v1/object/sign/a?token=t');
  });
});
