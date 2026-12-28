import { useEffect, useState } from 'react';
import {
	COLORS,
	DEFAULT_STYLE,
	LABEL_MODES,
	LABEL_SIZE_MAX,
	LABEL_SIZE_MIN,
	markDeclarations,
	saveStyle,
	SHAPES,
	watchStyle,
	type LabelMode,
	type MarkStyle,
} from '@/lib/mark-style';
import type { Level } from '@/lib/mastery';
import {
	DEFAULT_LAYOUT,
	saveLayout,
	SIZE_MAX,
	SIZE_MIN,
	SIZE_STEP,
	watchLayout,
	type SubtitleLayout,
} from '@/lib/subtitle-layout';
import {
	DEFAULT_TRANSLATION_STYLE,
	LOOKS,
	OPACITY_MIN,
	PAGE_COLOR,
	saveTranslationStyle,
	TRANSLATION_COLORS,
	TRANSLATION_SIZE_MAX,
	TRANSLATION_SIZE_MIN,
	translationDeclarations,
	watchTranslationStyle,
	type TranslationStyle,
} from '@/lib/translation-style';
import { Icon } from './Icon';

/** How marked words, translated pages and captions look. Every change shows at once, here and in open pages. */
export function StyleSettings() {
	const [style, setStyle] = useState<MarkStyle | null>(null);
	const [translation, setTranslation] = useState<TranslationStyle | null>(null);
	const [layout, setLayout] = useState<SubtitleLayout | null>(null);
	const [error, setError] = useState('');
	useEffect(() => watchStyle(setStyle), []);
	useEffect(() => watchTranslationStyle(setTranslation), []);
	useEffect(() => watchLayout(setLayout), []);
	if (!style || !translation || !layout) return null;

	function store(saved: Promise<void>) {
		setError('');
		saved.catch(() => setError('儲存失敗，請再試一次。'));
	}
	function change(next: Partial<MarkStyle>) {
		const changed = { ...style!, ...next };
		setStyle(changed);
		store(saveStyle(changed));
	}
	function changeTranslation(next: Partial<TranslationStyle>) {
		const changed = { ...translation!, ...next };
		setTranslation(changed);
		store(saveTranslationStyle(changed));
	}
	function resize(next: Partial<SubtitleLayout>) {
		const changed = { ...layout!, ...next };
		setLayout(changed);
		store(saveLayout(changed));
	}

	return (
		<>
			<fieldset>
				<legend>
					<Icon name="marker" />
					字典單字的樣式
				</legend>
				<Preview style={style} />
				<Choices
					title="形狀"
					names={SHAPES}
					value={style.shape}
					onChange={(shape) => change({ shape })}
					sample={(shape) => <Styled css={markDeclarations({ ...style, shape }, 1)}>bird</Styled>}
				/>
				<Swatches colors={COLORS} value={style.color} onChange={(color) => change({ color })} />
				<div className="setting">
					<label>
						<span>越熟顏色越淡</span>
						<input
							type="checkbox"
							className="toggle"
							checked={style.fades}
							onChange={(event) => change({ fades: event.currentTarget.checked })}
						/>
					</label>
				</div>
				<Choices
					title="網頁上的中文"
					names={LABEL_MODES}
					value={style.label}
					onChange={(label: LabelMode) => change({ label })}
				/>
				<Stepper
					label="網頁上的中文大小"
					value={style.labelSize}
					min={LABEL_SIZE_MIN}
					max={LABEL_SIZE_MAX}
					onChange={(labelSize) => change({ labelSize })}
				/>
			</fieldset>
			<fieldset>
				<legend>
					<Icon name="translate" />
					整頁翻譯的樣式
				</legend>
				<div className="preview translated">
					<p lang="en">Birds gather on a bough at dusk.</p>
					<p lang="zh-Hant" style={{ fontSize: `${(16 * translation.size) / 100}px` }}>
						<Styled css={translationDeclarations(translation)}>黃昏時，鳥兒聚集在樹枝上。</Styled>
					</p>
				</div>
				<Choices
					title="樣子"
					names={LOOKS}
					value={translation.look}
					onChange={(look) => changeTranslation({ look })}
					sample={(look) => (
						<Styled css={translationDeclarations({ ...translation, look, opacity: 100 })}>鳥</Styled>
					)}
				/>
				<Swatches
					colors={TRANSLATION_COLORS}
					value={translation.color}
					onChange={(color) => changeTranslation({ color })}
					withPageColor
				/>
				<Stepper
					label="不透明度"
					value={translation.opacity}
					min={OPACITY_MIN}
					max={100}
					onChange={(opacity) => changeTranslation({ opacity })}
				/>
				<Stepper
					label="譯文大小"
					value={translation.size}
					min={TRANSLATION_SIZE_MIN}
					max={TRANSLATION_SIZE_MAX}
					step={4}
					onChange={(size) => changeTranslation({ size })}
				/>
			</fieldset>
			<fieldset>
				<legend>
					<Icon name="captions" />
					影片字幕
				</legend>
				<Stepper
					label="英文字幕大小"
					value={layout.english}
					min={SIZE_MIN}
					max={SIZE_MAX}
					onChange={(english) => resize({ english })}
				/>
				<Stepper
					label="中文字幕大小"
					value={layout.chinese}
					min={SIZE_MIN}
					max={SIZE_MAX}
					onChange={(chinese) => resize({ chinese })}
				/>
			</fieldset>
			<button
				type="button"
				className="reset-style"
				onClick={() => {
					change(DEFAULT_STYLE);
					changeTranslation(DEFAULT_TRANSLATION_STYLE);
					resize(DEFAULT_LAYOUT);
				}}
			>
				恢復預設樣式和字幕位置
			</button>
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</>
	);
}

function Preview({ style }: { style: MarkStyle }) {
	const word = (text: string, meaning: string, level: Level) => (
		<span className="preview-word" data-label={style.label}>
			<Styled css={markDeclarations(style, level)}>{text}</Styled>
			<span lang="zh-Hant" style={{ fontSize: `${(11.5 * style.labelSize) / 100}px` }}>
				{meaning}
			</span>
		</span>
	);
	return (
		<div className="preview">
			<p lang="en">
				Birds {word('gather', '聚集', 1)} on a {word('bough', '樹枝', 2)} at{' '}
				{word('dusk', '黃昏', 3)}.
			</p>
			<small className="muted">由左到右：剛加入、有點熟、快學會</small>
		</div>
	);
}

/** Uses the same CSS text as web pages. */
function Styled({ css, children }: { css: string; children: string }) {
	return (
		<span
			ref={(element) => {
				if (element) element.style.cssText = css;
			}}
		>
			{children}
		</span>
	);
}

function Swatches({
	colors,
	value,
	onChange,
	withPageColor = false,
}: {
	colors: Record<string, string>;
	value: string;
	onChange: (color: string) => void;
	/** Offers the colour of the original text too. */
	withPageColor?: boolean;
}) {
	const color = value.toLowerCase();
	const isOwn = color !== PAGE_COLOR && !Object.hasOwn(colors, color);
	return (
		<div className="setting" role="group" aria-label="顏色">
			<span>顏色</span>
			<div className="swatches">
				{withPageColor && (
					<button
						type="button"
						className="swatch page-color"
						aria-label="跟原文一樣"
						title="跟原文一樣"
						aria-pressed={color === PAGE_COLOR}
						onClick={() => onChange(PAGE_COLOR)}
					>
						文
					</button>
				)}
				{Object.entries(colors).map(([value, name]) => (
					<button
						key={value}
						type="button"
						className="swatch"
						style={{ background: value }}
						aria-label={name}
						title={name}
						aria-pressed={color === value}
						onClick={() => onChange(value)}
					/>
				))}
				<label className="swatch own" data-chosen={isOwn || undefined} title="自訂顏色">
					<span className="visually-hidden">自訂顏色</span>
					<input
						type="color"
						value={color === PAGE_COLOR ? '#000000' : color}
						onChange={(event) => onChange(event.currentTarget.value)}
					/>
				</label>
			</div>
		</div>
	);
}

function Choices<Name extends string>({
	title,
	names,
	value,
	onChange,
	sample,
}: {
	title: string;
	names: Record<Name, string>;
	value: Name;
	onChange: (name: Name) => void;
	sample?: (name: Name) => React.ReactNode;
}) {
	return (
		<div className="setting" role="group" aria-label={title}>
			<span>{title}</span>
			<div className="choices">
				{(Object.keys(names) as Name[]).map((name) => (
					<button
						key={name}
						type="button"
						aria-pressed={name === value}
						onClick={() => onChange(name)}
					>
						{sample?.(name)}
						{names[name]}
					</button>
				))}
			</div>
		</div>
	);
}

function Stepper({
	label,
	value,
	min,
	max,
	step = SIZE_STEP,
	onChange,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step?: number;
	onChange: (value: number) => void;
}) {
	return (
		<div className="setting stepper-row">
			<span>{label}</span>
			<input
				type="range"
				aria-label={label}
				aria-valuetext={`${value}%`}
				min={min}
				max={max}
				step={step}
				value={value}
				onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
			/>
			<output>{value}%</output>
		</div>
	);
}
