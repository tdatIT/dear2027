import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, ApiError } from './client'
import type { InboxMessage, InboxPage, Me, MessageKind, Profile } from './types'

/** `null` means not signed in. */
export const useMe = () =>
  useQuery<Me | null>({
    queryKey: ['me'],
    queryFn: () =>
      api.me().catch((e) => {
        if (e instanceof ApiError && e.code === 'unauthenticated') return null
        throw e
      }),
    staleTime: 60_000,
  })

export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: Infinity })

const usernameCheck = (username: string) => ({
  queryKey: ['username', username],
  queryFn: () => api.checkUsername(username),
  staleTime: 30_000,
  retry: false,
})

/** Checks the username once typing pauses. `ask` answers at once and reuses a fresh result. */
export function useUsernameCheck(username: string, enabled: boolean) {
  const qc = useQueryClient()
  const [settled, setSettled] = useState(username)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(username), 400)
    return () => clearTimeout(timer)
  }, [username])
  const { data, isFetching } = useQuery({ ...usernameCheck(settled), enabled: enabled && settled === username })
  return {
    result: enabled && settled === username ? data : undefined,
    checking: enabled && (settled !== username || isFetching),
    ask: () => qc.fetchQuery(usernameCheck(username)),
    forget: () => qc.removeQueries({ queryKey: ['username'] }),
  }
}

export const useInbox = (kind: MessageKind) =>
  useInfiniteQuery({
    queryKey: ['inbox', kind],
    queryFn: ({ pageParam }) => api.inbox(kind, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next_cursor,
  })

export function useCache() {
  const qc = useQueryClient()
  const edit = (kind: MessageKind, fn: (items: InboxMessage[]) => InboxMessage[], removed = 0) =>
    qc.setQueryData<InfiniteData<InboxPage, string | undefined>>(['inbox', kind], (old) =>
      old && {
        ...old,
        pages: old.pages.map((p) => ({
          ...p,
          items: fn(p.items),
          counts: {
            wishes: p.counts.wishes - (kind === 'wish' ? removed : 0),
            questions: p.counts.questions - (kind === 'question' ? removed : 0),
          },
        })),
      },
    )
  return {
    signIn(me: Me) {
      qc.removeQueries({ queryKey: ['inbox'] })
      qc.removeQueries({ queryKey: ['questions'] })
      qc.setQueryData(['me'], me)
    },
    setProfile(profile: Profile) {
      qc.setQueryData<Me | null>(['me'], (me) => me && { ...me, profile })
      // `visible` of every message depends on the public switches.
      void qc.invalidateQueries({ queryKey: ['inbox'] })
    },
    putMessage(m: InboxMessage) {
      edit(m.kind, (items) => items.map((x) => (x.id === m.id ? m : x)))
      qc.removeQueries({ queryKey: ['questions'] })
    },
    dropMessage(m: InboxMessage) {
      edit(m.kind, (items) => items.filter((x) => x.id !== m.id), 1)
      qc.removeQueries({ queryKey: ['questions'] })
      void qc.invalidateQueries({ queryKey: ['inbox'] })
    },
  }
}

/** Every question in the inbox, for listening mode. */
export const useAllQuestions = () =>
  useQuery({
    queryKey: ['questions'],
    queryFn: async () => {
      const all: InboxMessage[] = []
      let cursor: string | undefined
      do {
        const page: InboxPage = await api.inbox('question', cursor, 50)
        all.push(...page.items)
        cursor = page.next_cursor
      } while (cursor)
      return all
    },
  })
