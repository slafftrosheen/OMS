// src/routes/api/chat/messages/+server.ts
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { ChatService } from '$lib/server/chat/ChatService';
import { messageAttachments, nonVoiceAttachments } from '$lib/server/chat/voice-service';
import { chatCursorFilter, chatPage, decodeChatCursor, validChatTimestamp } from '$lib/server/chat/history';

/**
 * GET /api/chat/messages - Get messages for a room or order
 * Supports both roomId (general chat) and orderId (order-specific chat)
 */
export const GET: RequestHandler = async ({ url, locals }) => {
    if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
    const roomId = url.searchParams.get('roomId');
    const orderId = url.searchParams.get('orderId');
    const before = url.searchParams.get('before') || undefined;
    const cursorValue = url.searchParams.get('cursor');
    const cursor = cursorValue ? decodeChatCursor(cursorValue) : null;
    const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('limit') || '100', 10) || 100));
    if ((cursorValue !== null && !cursor) || (before && !validChatTimestamp(before)) || (cursor && before) || (roomId && orderId)) {
        return json({ success: false, error: 'Invalid conversation or history cursor', messages: [] }, { status: 400 });
    }

    // Handle room-based chat (general, workstations, logistics)
    if (roomId && !orderId) {
        try {
            // Ensure database connection
            if (!locals.supabase) {
                console.error('Supabase client not available');
                return json({ 
                    success: false, messages: [], hasMore: false, error: 'Database not available'
                }, { status: 503 });
            }

            // Fetch messages from chat_messages table
            let query = locals.supabase
                .from('chat_messages')
                .select('id, room_id, user_id, content, text, attachments, created_at')
                .eq('room_id', roomId)
                .eq('is_deleted', false)
                .order('created_at', { ascending: false })
                .order('id', { ascending: false })
                .limit(limit + 1);

            if (cursor) query = query.or(chatCursorFilter(cursor));
            else if (before) {
                query = query.lt('created_at', before);
            }

            const { data, error } = await query;

            if (error) {
                console.error('Error fetching room messages:', error);
                return json({ 
                    success: false, messages: [], hasMore: false, error: 'Failed to fetch messages'
                }, { status: 500 });
            }
            const page = chatPage(data || [], limit);
            const messages = page.rows;

            // Get unique user IDs and fetch profiles
            const userIds = [...new Set(messages?.map(m => m.user_id).filter(Boolean))];
            let profiles: Record<string, any> = {};
            
            if (userIds.length > 0) {
                const { data: profileData } = await locals.supabase
                    .from('profiles')
                    .select('id, display_name, username, avatar_url')
                    .in('id', userIds);
                
                profiles = Object.fromEntries(
                    (profileData || []).map(p => [p.id, p])
                );
            }

            // Transform to expected format
            const stored = await messageAttachments(locals.supabase, (messages || []).map(msg => msg.id), true);
            const transformedMessages = (messages || []).map(msg => ({
                id: msg.id,
                roomId: msg.room_id,
                authorId: msg.user_id || 'system',
                text: msg.content ?? msg.text,
                attachments: [
                    ...nonVoiceAttachments(msg.attachments).filter(item =>
                        typeof item === 'string' || !stored.get(msg.id)?.some(file => file.id === item.id)),
                    ...(stored.get(msg.id) || [])
                ],
                ts: msg.created_at,
                mentions: [],
                variant: msg.user_id ? 'user' : 'system',
                author: msg.user_id && profiles[msg.user_id] ? {
                    id: profiles[msg.user_id].id,
                    displayName: profiles[msg.user_id].display_name,
                    username: profiles[msg.user_id].username,
                    avatarUrl: profiles[msg.user_id].avatar_url
                } : null
            }));

            // Reverse to get chronological order
            transformedMessages.reverse();

            return json({
                success: true,
                messages: transformedMessages,
                hasMore: page.hasMore,
                nextCursor: page.nextCursor
            }, { headers: { 'cache-control': 'private, no-store' } });
        } catch (err) {
            console.error('Unexpected error fetching room messages:', err);
            return json({ 
                success: false, messages: [], hasMore: false
            }, { status: 500 });
        }
    }

    // Handle order-specific chat
    if (orderId) {
        // Require authentication for order chat
        if (!locals.user) {
            return json({ error: 'Unauthorized' }, { status: 401 });
        }

        if (!locals.supabase) {
            return json({ 
                success: false,
                error: 'Database not available',
                messages: [] 
            }, { status: 503 });
        }

        const chatService = new ChatService(locals.supabase);

        try {
            const page = await chatService.getMessagePage(orderId, limit, before, cursor ?? undefined);

            return json({
                success: true,
                messages: page.messages,
                hasMore: page.hasMore,
                nextCursor: page.nextCursor
            }, { headers: { 'cache-control': 'private, no-store' } });
        } catch (err) {
            console.error('Error fetching order messages:', err);
            return json({ 
                success: false,
                error: 'Failed to fetch messages',
                messages: [] 
            }, { status: 500 });
        }
    }

    // Neither roomId nor orderId provided
    return json({ 
        success: false,
        error: 'Either roomId or orderId is required',
        messages: [] 
    }, { status: 400 });
};

/**
 * POST /api/chat/messages - Send a message to a room or order
 */
export const POST: RequestHandler = async ({ request, locals }) => {
    if (!locals.user) return json({ error: 'Unauthorized' }, { status: 401 });
    try {
        const body = await request.json();
        const { roomId, orderId, text, authorId, variant, mentions, event } = body;

        if (typeof text !== 'string' || text.trim().length === 0) {
            return json({ error: 'Message text required' }, { status: 400 });
        }

        // Handle room-based message
        if (roomId && !orderId) {
            if (!locals.supabase) {
                return json({ error: 'Database not available' }, { status: 503 });
            }

            // Insert message into database
            const { data: message, error } = await locals.supabase
                .from('chat_messages')
                .insert({
                    room_id: roomId,
                    user_id: locals.user?.id || null,
                    text: text.trim(),
                    content: text.trim(),
                    attachments: []
                })
                .select('id, room_id, user_id, content, created_at')
                .single();

            if (error) {
                console.error('Error saving room message:', error);
                return json({ error: 'Failed to save message' }, { status: 500 });
            }

            // Fetch profile for the user
            let author = null;
            if (message.user_id) {
                const { data: profile } = await locals.supabase
                    .from('profiles')
                    .select('id, display_name, username, avatar_url')
                    .eq('id', message.user_id)
                    .single();
                
                if (profile) {
                    author = {
                        id: profile.id,
                        displayName: profile.display_name,
                        username: profile.username,
                        avatarUrl: profile.avatar_url
                    };
                }
            }

            // Return message in expected format
            return json({
                success: true,
                message: {
                    id: message.id,
                    roomId: message.room_id,
                    authorId: message.user_id || 'system',
                    text: message.content,
                    ts: message.created_at,
                    mentions: mentions || [],
                    variant: message.user_id ? 'user' : 'system',
                    author
                }
            });
        }

        // Handle order-specific message
        if (orderId) {
            if (!locals.user) {
                return json({ error: 'Unauthorized' }, { status: 401 });
            }

            if (!locals.supabase) {
                return json({ error: 'Database not available' }, { status: 503 });
            }

            const chatService = new ChatService(locals.supabase);

            const chatMessage = await chatService.sendMessage(
                orderId,
                locals.user.id,
                text,
                Array.isArray(body.attachments) ? body.attachments.filter((item: unknown) => typeof item === 'string') : undefined,
                body.replyTo
            );

            return json({
                success: true,
                message: chatMessage
            });
        }

        // Neither roomId nor orderId provided
        return json({ error: 'Either roomId or orderId is required' }, { status: 400 });
    } catch (err) {
        console.error('Error sending message:', err);
        return json({ 
            success: false,
            error: 'Failed to send message' 
        }, { status: 500 });
    }
};
