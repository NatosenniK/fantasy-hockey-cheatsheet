interface PlayerHeadshotProps {
	imageUrl?: string
	width: number
	height: number
	className?: string
}

export function PlayerHeadshot(props: PlayerHeadshotProps) {
	return (
		<div
			className={`rounded-full ${props.className ?? ''}`.trim()}
			style={{
				backgroundImage: props.imageUrl ? `url(${props.imageUrl})` : '',
				backgroundSize: 'cover',
				backgroundPosition: 'center',
				width: props.width,
				height: props.height,
			}}
		></div>
	)
}
