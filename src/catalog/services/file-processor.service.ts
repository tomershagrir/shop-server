// src/catalog/services/file-processor.service.ts
import { Injectable } from '@nestjs/common';
import * as XLSX from 'xlsx';
import * as Papa from 'papaparse';
import * as mammoth from 'mammoth';

export interface ProcessedFileData {
    content: string;
    type: 'excel' | 'csv' | 'word' | 'text';
    rawData?: any;
}

@Injectable()
export class FileProcessorService {
    
    async processFile(buffer: Buffer, filename: string, mimetype: string): Promise<ProcessedFileData> {
        const extension = this.getFileExtension(filename);
        
        switch (true) {
            case this.isExcelFile(extension, mimetype):
                return this.processExcelFile(buffer);
            
            case this.isCsvFile(extension, mimetype):
                return this.processCsvFile(buffer);
            
            case this.isWordFile(extension, mimetype):
                return this.processWordFile(buffer);
            
            default:
                // Try to process as plain text
                return this.processTextFile(buffer);
        }
    }

    private getFileExtension(filename: string): string {
        return filename.split('.').pop()?.toLowerCase() || '';
    }

    private isExcelFile(extension: string, mimetype: string): boolean {
        const excelExtensions = ['xlsx', 'xls'];
        const excelMimetypes = [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel'
        ];
        return excelExtensions.includes(extension) || excelMimetypes.includes(mimetype);
    }

    private isCsvFile(extension: string, mimetype: string): boolean {
        return extension === 'csv' || mimetype === 'text/csv';
    }

    private isWordFile(extension: string, mimetype: string): boolean {
        const wordExtensions = ['docx', 'doc'];
        const wordMimetypes = [
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword'
        ];
        return wordExtensions.includes(extension) || wordMimetypes.includes(mimetype);
    }

    private async processExcelFile(buffer: Buffer): Promise<ProcessedFileData> {
        try {
            const workbook = XLSX.read(buffer, { type: 'buffer' });
            let allData: any[] = [];
            let textContent = '';

            // Process all sheets
            workbook.SheetNames.forEach(sheetName => {
                const worksheet = workbook.Sheets[sheetName];
                const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
                allData = allData.concat(jsonData);
                
                // Convert to text for AI analysis
                const sheetText = XLSX.utils.sheet_to_csv(worksheet);
                textContent += `\n=== Sheet: ${sheetName} ===\n${sheetText}\n`;
            });

            return {
                content: textContent,
                type: 'excel',
                rawData: allData
            };
        } catch (error) {
            throw new Error(`Failed to process Excel file: ${error.message}`);
        }
    }

    private async processCsvFile(buffer: Buffer): Promise<ProcessedFileData> {
        try {
            const csvContent = buffer.toString('utf-8');
            
            return new Promise((resolve, reject) => {
                Papa.parse(csvContent, {
                    header: false,
                    skipEmptyLines: true,
                    complete: (results) => {
                        const textContent = results.data
                            .map(row => Array.isArray(row) ? row.join(',') : row)
                            .join('\n');
                        
                        resolve({
                            content: textContent,
                            type: 'csv',
                            rawData: results.data
                        });
                    },
                    error: (error) => {
                        reject(new Error(`Failed to process CSV file: ${error.message}`));
                    }
                });
            });
        } catch (error) {
            throw new Error(`Failed to process CSV file: ${error.message}`);
        }
    }

    private async processWordFile(buffer: Buffer): Promise<ProcessedFileData> {
        try {
            const result = await mammoth.extractRawText({ buffer });
            
            return {
                content: result.value,
                type: 'word',
                rawData: result
            };
        } catch (error) {
            throw new Error(`Failed to process Word file: ${error.message}`);
        }
    }

    private async processTextFile(buffer: Buffer): Promise<ProcessedFileData> {
        try {
            const content = buffer.toString('utf-8');
            
            return {
                content,
                type: 'text',
                rawData: content
            };
        } catch (error) {
            throw new Error(`Failed to process text file: ${error.message}`);
        }
    }

    validateFileSize(size: number, maxSizeMB: number = 10): boolean {
        const maxSizeBytes = maxSizeMB * 1024 * 1024;
        return size <= maxSizeBytes;
    }

    validateFileType(filename: string, mimetype: string): boolean {
        const allowedExtensions = ['xlsx', 'xls', 'csv', 'docx', 'doc', 'txt'];
        const allowedMimetypes = [
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-excel',
            'text/csv',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/msword',
            'text/plain'
        ];

        const extension = this.getFileExtension(filename);
        return allowedExtensions.includes(extension) || allowedMimetypes.includes(mimetype);
    }
}