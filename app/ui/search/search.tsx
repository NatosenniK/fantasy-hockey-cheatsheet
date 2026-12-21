'use client'

import { faSearch } from '@fortawesome/free-solid-svg-icons'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { useDebouncedCallback } from 'use-debounce'
import { NHLPlayerAPI } from '../../lib/api/external/nhl/nhl-player.api'
import { useCallback, useEffect, useReducer, useRef } from 'react'
import { PlayerSearch } from '../../lib/api/external/nhl/nhl-player.types'
import { findPlayer } from '../../lib/actions'
import PlayerStatSkeleton from '../visuals/skeletons'
import { searchInitialState, searchReducer } from './search-reducer'
import { SelectedPlayerDetails } from '@/app/lib/types/custom.types'

const DEFAULT_RECENT_WINDOW = 10

export default function Search({
	placeholder,
	onPlayerSelection,
	hideLoading,
}: {
	placeholder: string
	onPlayerSelection: (playerDetails: SelectedPlayerDetails | null) => void
	hideLoading?: boolean
}) {
	const dropdownRef = useRef<HTMLDivElement>(null)
	const onPlayerSelectionRef = useRef(onPlayerSelection)

	useEffect(() => {
		onPlayerSelectionRef.current = onPlayerSelection
	}, [onPlayerSelection])

	const [state, dispatch] = useReducer(searchReducer, searchInitialState())

	const handleSearch = useDebouncedCallback((term: string) => {
		if (term.trim()) {
			NHLPlayerAPI.searchForPlayer(term)
				.then((result) => {
					dispatch({ type: 'SET_SEARCH_RESULTS', payload: result })
				})
				.catch((error) => {
					console.error('Search failed:', error)
				})
		} else {
			dispatch({ type: 'SET_SEARCH_RESULTS', payload: [] })
		}
	}, 300)

	const handleClick = useCallback(async (player: PlayerSearch) => {
		dispatch({ type: 'SET_SEARCH_TERM', payload: player.name })
		dispatch({ type: 'SET_SHOW_DROPDOWN', payload: false })
		dispatch({ type: 'SET_IS_LOADING', payload: true })
		onPlayerSelectionRef.current(null)
		try {
			const playerData = await findPlayer(player.playerId, DEFAULT_RECENT_WINDOW, player.lastTeamAbbrev)
			onPlayerSelectionRef.current(playerData)
		} catch (error) {
			console.error('Failed to load player stats:', error)
		} finally {
			dispatch({ type: 'SET_IS_LOADING', payload: false })
		}
	}, [])

	const handleClickOutside = (event: MouseEvent) => {
		if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
			dispatch({ type: 'SET_SHOW_DROPDOWN', payload: false })
		}
	}

	useEffect(() => {
		document.addEventListener('mousedown', handleClickOutside)
		return () => {
			document.removeEventListener('mousedown', handleClickOutside)
		}
	}, [])

	useEffect(() => {
		if (state.selectedPlayer) {
			handleClick(state.selectedPlayer)
		}
	}, [state.selectedPlayer, handleClick])

	return (
		<div>
			<div className="relative flex flex-1 flex-shrink-0" ref={dropdownRef}>
				<label htmlFor="search" className="sr-only">
					Search
				</label>
				<div className="relative flex flex-grow items-end">
					<div className="w-full">
						<div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
							Player Search
						</div>
						<div className="relative">
							<FontAwesomeIcon
								icon={faSearch}
								className="fa-fw pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-sky-300/80"
							/>
							<input
								className="glass-input block w-full rounded-2xl py-3 pl-11 pr-4 text-sm text-white placeholder:text-slate-400"
								value={state.searchTerm}
								placeholder={placeholder}
								onChange={(e) => {
									dispatch({ type: 'SET_SEARCH_TERM', payload: e.target.value })
									dispatch({ type: 'SET_SHOW_DROPDOWN', payload: true })
									handleSearch(e.target.value)
								}}
								onFocus={() => dispatch({ type: 'SET_SHOW_DROPDOWN', payload: true })}
							/>
						</div>
					</div>
					{state.showDropdown && state.searchResults.length > 0 && (
						<div className="glass-dropdown absolute top-full left-0 w-full rounded-2xl z-50 max-h-80 overflow-y-auto mt-2 p-1.5">
							{state.searchResults.map((player) => (
								<div
									key={player.playerId}
									className="py-2.5 px-3.5 rounded-xl hover:bg-white/10 cursor-pointer text-sm text-white flex items-center justify-between transition-colors"
									onClick={() => {
										dispatch({ type: 'SET_SELECTED_PLAYER', payload: player })
									}}
								>
									<span className="font-medium">{player.name}</span>
									<span className="glass-pill text-xs px-2 py-0.5 rounded-full text-sky-300">
										{player.lastTeamAbbrev}
									</span>
								</div>
							))}
						</div>
					)}
				</div>
			</div>
			{state.isLoading && !hideLoading && (
				<div>
					<PlayerStatSkeleton />
				</div>
			)}
		</div>
	)
}
