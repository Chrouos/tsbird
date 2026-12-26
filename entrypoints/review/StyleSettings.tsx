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
	type Shape,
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

/** How marked words and captions look. Every change shows at once, here and in open pages. */
export function StyleSettings() {
	const [style, setStyle] = useState<MarkStyle | null>(null);
	const [layout, setLayout] = useState<SubtitleLayout | null>(null);
	const [error, setError] = useState('');
	useEffect(() => watchStyle(setStyle), []);
	useEffect(() => watchLayout(setLayout), []);
	if (!style || !layout) return null;

	function store(saved: Promise<void>) {
		setError('');
		saved.catch(() => setError('儲存失敗，請再試一次。'));
	}
	function change(next: Partial<MarkStyle>) {
		const changed = { ...style!, ...next };
		setStyle(changed);
		store(saveStyle(changed));
	}
	function resize(next: Partial<SubtitleLayout>) {
		const changed = { ...layout!, ...next };
		setLayout(changed);
		store(saveLayout(changed));
	}
	const color = style.color.toLowerCase();
	const isOwnColor = !Object.hasOwn(COLORS, color);

	return (
		<>
			<fieldset>
				<legend>字典單字的樣式</legend>
				<Preview style={style} />
				<Choices
					title="形狀"
					names={SHAPES}
					value={style.shape}
					onChange={(shape) => change({ shape })}
					sample={(shape) => <Marked style={{ ...style, shape }} level={1} text="bird" />}
				/>
				<div className="setting" role="group" aria-label="顏色">
					<span>顏色</span>
					<div className="swatches">
						{Object.entries(COLORS).map(([value, name]) => (
							<button
								key={value}
								type="button"
								className="swatch"
								style={{ background: value }}
								aria-label={name}
								title={name}
								aria-pressed={color === value}
								onClick={() => change({ color: value })}
							/>
						))}
						<label className="swatch own" data-chosen={isOwnColor || undefined} title="自訂顏色">
							<span className="visually-hidden">自訂顏色</span>
							<input
								type="color"
								value={color}
								onChange={(event) => change({ color: event.currentTarget.value })}
							/>
						</label>
					</div>
				</div>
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
				<legend>影片字幕</legend>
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
			<Marked style={style} level={level} text={text} />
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

function Marked({ style, level, text }: { style: MarkStyle; level: Level; text: string }) {
	// The same rules as on web pages, which are written as CSS text.
	return (
		<span
			lang="en"
			ref={(element) => {
				if (element) element.style.cssText = markDeclarations(style, level);
			}}
		>
			{text}
		</span>
	);
}

function Choices<Name extends Shape | LabelMode>({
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
	onChange,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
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
				step={SIZE_STEP}
				value={value}
				onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
			/>
			<output>{value}%</output>
		</div>
	);
}
