import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { ConfigService } from 'app/app.service';

@Injectable({
  providedIn: 'root'
})
export class AllAssignedService {

  constructor(
    private http: HttpClient,
    private configService: ConfigService
  ) { }

  getAssignedVARecords(pager?: {paging?: boolean, page_number?: number, limit?: number}, include_deleted?: string, va_id?: string, coder?: any) {
    // Built as a list and joined, rather than the previous truthy-checked
    // string concatenation - that treated `paging: false` as "not provided"
    // (false is falsy too), so the backend never actually saw paging=false
    // and always fell back to its own paginated default. `!== undefined`
    // lets a caller explicitly request the unpaginated full set.
    const queryParams: string[] = [];
    if (pager?.paging !== undefined) queryParams.push(`paging=${pager.paging}`);
    if (pager?.page_number) queryParams.push(`page_number=${pager.page_number}`);
    if (pager?.limit) queryParams.push(`limit=${pager.limit}`);
    if (include_deleted) queryParams.push(`include_deleted=${include_deleted}`);
    if (va_id) queryParams.push(`va_id=${va_id}`);
    if (coder) queryParams.push(`coder=${coder}`);
    const params = queryParams.length ? `?${queryParams.join('&')}` : '';

    return this.http.get(`${this.configService.API_URL}/pcva/va-assignments${params}`);
  }
  
}
