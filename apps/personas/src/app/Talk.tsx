import type { Post } from "@gaiaprotocol/personas";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { askToComeIn, heardFollows, written } from "../lib/acts.ts";
import { useYou } from "../lib/personas.ts";
import { usePost } from "../lib/posts.ts";
import { talkQuery } from "../lib/queries.ts";
import { aboutOf, momentOf } from "../lib/words.ts";
import { Acts } from "./Acts.tsx";
import { Writer } from "./Composer.tsx";
import { FollowButton } from "./FollowButton.tsx";
import { Columns, Title } from "./Frame.tsx";
import { FaceLink, Name, PersonLink } from "./Gods.tsx";
import { useTitle } from "./hooks.ts";
import { Lines, Trouble, Waiting } from "./Lines.tsx";
import { Body, Gone, isGone, More, PostRow } from "./PostRow.tsx";
import { Side } from "./Side.tsx";

/** A post, what it answers, and the answers to it. */
export function Talk({ code }: { code: string }) {
  const post = usePost(code);
  const you = useYou();
  const going = useInfiniteQuery(talkQuery(code));
  const talk = going.data?.pages[0];
  const above = talk?.above ?? [];
  const open = useRef<HTMLDivElement>(null);
  useTitle(post?.by.god ? `God #${post.by.god.id}` : "Post");

  const god = post?.by.god?.id;
  const follows = talk?.follows;
  useEffect(() => {
    if (follows !== undefined) heardFollows(god, follows);
  }, [god, follows]);

  // What comes before it arrives above it. The post that they came for stays where it was.
  const hasAbove = above.length > 0;
  useLayoutEffect(() => {
    if (hasAbove && scrollY < 40) open.current?.scrollIntoView();
  }, [hasAbove]);

  const isYours = Boolean(post && you?.person && post.by.id === you.person.id);
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <Title>Post</Title>
      </div>
      {above.map((one) => (
        <PostRow key={one} code={one} thread isInTalk />
      ))}
      <div ref={open} className="scroll-mt-13.25">
        {post ? (
          isGone(post) ? (
            <Gone post={post} />
          ) : (
            <Open post={post} />
          )
        ) : going.error ? (
          <Trouble error={going.error} again={() => void going.refetch()} />
        ) : (
          <Waiting count={1} />
        )}
      </div>
      {post?.answerable && you?.person && <Writer answers={code} />}
      {post && !you && (
        <button
          type="button"
          className="row justify-center border-b border-line py-3.5 font-semibold text-accent"
          onClick={askToComeIn}
        >
          Connect a wallet to answer
        </button>
      )}
      {(post || !going.error) && (
        <Lines
          going={going}
          fresh={written}
          isInTalk
          below={isYours ? code : undefined}
          empty={
            <p className="px-6 py-12 text-center text-muted">
              {post?.answerable ? "Nobody has answered so far." : "There are no answers."}
            </p>
          }
        />
      )}
    </Columns>
  );
}

/** The post that the page is about. */
function Open({ post }: { post: Post }) {
  const { by, code, at } = post;
  return (
    <article className="border-b border-line px-4 pt-3.5">
      <div className="flex items-center gap-3">
        <FaceLink person={by} size={48} />
        <div className="min-w-0 flex-1 leading-[1.35]">
          <PersonLink person={by} className="flex items-center gap-1.5 hover:underline">
            <Name person={by} />
          </PersonLink>
          <small className="block text-sm text-muted">{aboutOf(by)}</small>
        </div>
        <FollowButton person={by} />
        <More code={code} />
      </div>
      <Body post={post} large />
      <p className="mt-3.25 border-b border-line pb-3.25 text-muted">
        <time dateTime={new Date(at).toISOString()}>{momentOf(at)}</time>
      </p>
      <div className="py-1.25 *:mt-0">
        <Acts post={post} large />
      </div>
    </article>
  );
}
