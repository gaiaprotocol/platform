import { type CSSProperties, type ReactNode, type Ref, useId } from "react";
import { type Lettering, SUFFIX_WIDTH, widthOf } from "../lib/names.ts";
import hangulLetters from "../styles/hangul.css?url";

const sized = (text: string) => ({ "--width": widthOf(text) + SUFFIX_WIDTH }) as CSSProperties;

/** Loads the letters that Cinzel, our Latin one, does not have. */
const MoreLetters = ({ text }: { text: string }) =>
  /\p{Script=Hangul}/u.test(text) && <link rel="stylesheet" href={hangulLetters} />;

const segmenter = new Intl.Segmenter();

function Letters({ text, from }: { text: string; from: number }) {
  return Array.from(segmenter.segment(text), ({ segment, index }, i) => (
    <span key={index} className="stone-letter" style={{ "--index": from + i } as CSSProperties}>
      {segment}
    </span>
  ));
}

/** A name on its stone. */
export function Stone({
  name,
  lettering,
  suffix = true,
  cutting = false,
  heading = false,
  id,
}: {
  name: string;
  lettering: Lettering;
  /** Whether .gaia follows. */
  suffix?: boolean;
  /** Cuts the letters one by one, for a name that was just registered. */
  cutting?: boolean;
  /** Whether the name is the page's title. */
  heading?: boolean;
  /** Lets the Worker find the stone in the static page. */
  id?: string;
}) {
  const Line = heading ? "h1" : "p";
  return (
    <div id={id} className="stone" data-lettering={lettering} style={sized(name)}>
      <MoreLetters text={name} />
      <div className="stone-edge">
        <div className="stone-face">
          <Line className="stone-line" aria-label={cutting ? `${name}.gaia` : undefined}>
            <span className="stone-guides">
              <span id={id && `${id}-name`} className="stone-name">
                {cutting ? <Letters text={name} from={0} /> : name}
              </span>
              {suffix && (
                <span className="stone-suffix">
                  {cutting ? <Letters text=".gaia" from={name.length} /> : ".gaia"}
                </span>
              )}
            </span>
          </Line>
        </div>
      </div>
    </div>
  );
}

/** A stone to type a name on. */
export function StoneField({
  label,
  value,
  onChange,
  lettering,
  input,
  describedBy,
}: {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  lettering: Lettering;
  input: Ref<HTMLInputElement>;
  describedBy: string;
}) {
  const id = useId();
  const placeholder = "yourname";
  const shown = value || placeholder;
  return (
    <label
      htmlFor={id}
      className="stone stone-field"
      data-lettering={lettering}
      style={sized(shown)}
    >
      <MoreLetters text={value} />
      <span className="sr-only">{label}</span>
      <span className="stone-edge">
        <span className="stone-face">
          <span className="stone-line">
            <span className="stone-guides">
              <span className="stone-cell stone-name">
                <span className="stone-copy" aria-hidden="true">
                  {shown}
                </span>
                <input
                  ref={input}
                  id={id}
                  className="stone-input"
                  type="text"
                  size={1}
                  value={value}
                  placeholder={placeholder}
                  aria-describedby={describedBy}
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  onChange={(event) => onChange(event.target.value)}
                />
              </span>
              <span className="stone-suffix" aria-hidden="true">
                .gaia
              </span>
            </span>
          </span>
        </span>
      </span>
    </label>
  );
}
