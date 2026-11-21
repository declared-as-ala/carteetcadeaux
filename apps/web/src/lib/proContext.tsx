'use client';
import { createContext, useContext } from 'react';
import { Me } from './api';

export const MeCtx = createContext<Me | null>(null);
export const useProMe = () => useContext(MeCtx)!;
